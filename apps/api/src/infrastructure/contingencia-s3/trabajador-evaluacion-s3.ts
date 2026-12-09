import { Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { EvaluacionS3UseCase } from '../../application/use-cases/contingencia-s3/evaluacion-s3.use-case';
import { ESTADOS_EN_MARCHA } from '../../domain/contingencia-s3/evaluacion-s3';
import type { EjecucionEvaluacion, EvaluacionS3RepositorioPort } from '../../domain/ports/out/evaluacion-s3.port';

/**
 * Trabajador de la evaluación documental S3 (§7.38). Avanza paso a paso la ejecución cuyo arriendo toma en la base: dos
 * procesos nunca la avanzan a la vez y, si este muere, otro (o él mismo al reiniciar) la retoma al vencer el arriendo,
 * desde el último punto de control. Al tomarla, los documentos que quedaron «leyendo» vuelven a la cola.
 *
 * `autoReanudar`: tras una falla TRANSITORIA de S3 (red caída, AWS no disponible, credenciales que expiran) la ejecución
 * queda en «error» y este trabajador la reanuda solo, con espera creciente (1, 2, 4… hasta 10 min). Lo usa la CLI.
 * En proceso dentro de la API SOLO en `dev` (la cola en proceso está prohibida en pre/prod).
 */
export class TrabajadorEvaluacionS3 implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('EvaluacionS3');
  readonly dueno = `sipra-${randomUUID()}`;
  private ocupado = false;
  private deteniendo = false;
  private actual: string | null = null;
  private intervalo: NodeJS.Timeout | null = null;

  constructor(
    private readonly repo: EvaluacionS3RepositorioPort,
    private readonly casoDeUso: EvaluacionS3UseCase,
    private readonly opciones: { habilitado: boolean; segundosArriendo: number; bucket: string; sondeoMs?: number; autoReanudar?: boolean },
  ) {}

  onModuleInit(): void {
    if (!this.opciones.habilitado) return;
    this.intervalo = setInterval(() => void this.despertar(), this.opciones.sondeoMs ?? 5000);
    this.intervalo.unref();
    setTimeout(() => void this.despertar(), 1000).unref();
  }

  async onModuleDestroy(): Promise<void> {
    this.detener();
    if (this.intervalo) clearInterval(this.intervalo);
    for (let i = 0; i < 300 && this.ocupado; i++) await new Promise((r) => setTimeout(r, 100));
    if (this.actual) await this.repo.liberarArriendo(this.actual, this.dueno).catch(() => undefined);
  }

  detener(): void {
    this.deteniendo = true;
    // Con la cola continua (P4) el paso en curso deja de tomar documentos y vacía lo ya calculado (cierre ordenado).
    this.casoDeUso.solicitarDetencion();
  }

  async despertar(): Promise<void> {
    if (!this.opciones.habilitado || this.ocupado || this.deteniendo) return;
    this.ocupado = true;
    try {
      for (;;) {
        if (this.deteniendo) return;
        const ej = await this.repo.tomarArriendo(this.dueno, this.opciones.segundosArriendo);
        if (!ej) {
          if (this.opciones.autoReanudar && (await this.reanudarSiTransitoria())) continue;
          return;
        }
        await this.casoDeUso.alTomarArriendo(ej, this.dueno);
        await this.correr(ej);
      }
    } catch (e) {
      this.log.warn(`trabajador: ${(e as Error).name}`); // sin detalle: podría contener datos de la consulta
    } finally {
      this.ocupado = false;
      this.actual = null;
    }
  }

  /** Reanuda la última ejecución detenida por una falla transitoria de S3, si ya pasó su espera. */
  private async reanudarSiTransitoria(): Promise<boolean> {
    const ej = await this.repo.ultima(this.opciones.bucket);
    if (!ej || ej.estado !== 'error' || !/^s3_(error_aws|sin_credenciales|acceso_denegado)/.test(ej.errorCodigo ?? '')) return false;
    const espera = Math.min(600, 60 * 2 ** Math.min(4, Math.max(0, ej.errores - 1))) * 1000;
    if (Date.now() - ej.actualizadoEn.getTime() < espera) return false;
    this.log.warn(`ejecucion=${ej.id} reanudación automática tras ${ej.errorCodigo} (intento ${ej.errores})`);
    return (await this.repo.reanudar(ej.id)) !== null;
  }

  private async correr(inicial: EjecucionEvaluacion): Promise<void> {
    let ej: EjecucionEvaluacion | null = inicial;
    this.actual = ej.id;
    this.log.log(`ejecucion=${ej.id} tomada estado=${ej.estado}`);
    while (ej && !this.deteniendo) {
      const r = await this.casoDeUso.ejecutarPaso(ej, this.dueno);
      if (r === 'detenido') break;
      ej = await this.repo.obtener(ej.id);
      if (!ej || !ESTADOS_EN_MARCHA.includes(ej.estado)) break;
    }
    const fin = await this.repo.obtener(inicial.id);
    this.log.log(`ejecucion=${inicial.id} estado=${fin?.estado ?? 'desconocido'} evaluados=${fin?.documentosEvaluados ?? 0}`);
    if (this.deteniendo) await this.repo.liberarArriendo(inicial.id, this.dueno);
  }
}
