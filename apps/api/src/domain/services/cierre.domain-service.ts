import { EstadoPractica, NOTA_MINIMA_APROBACION, Practica } from '../entities/practica.entity';

/**
 * Condiciones de cierre: el 100 % de los documentos aprobados y la calificación
 * del docente. Cuando ambas se cumplen la práctica pasa de «En práctica» a
 * «Cerrado» (o a «Reprueba» si la nota no alcanza 3,0).
 *
 * «Evalúa tu proceso» sigue habilitada y se informa (`evaluaTuProceso`), pero
 * desde la validación con usuarios (dic. 2026) NO es obligatoria para cerrar:
 * no figura en `faltantes` ni condiciona `puedeCerrar`.
 */
export interface CondicionesCierre {
  porcentajeAprobado: number;
  evaluaTuProcesoRespondido: boolean;
  nota: number | null;
}

export interface EstadoCierre {
  documentosAprobados: boolean;
  /** Informativo: el estudiante respondió «Evalúa tu proceso». No condiciona el cierre. */
  evaluaTuProceso: boolean;
  calificacion: boolean;
  enPractica: boolean;
  puedeCerrar: boolean;
  /** Lo que falta, en el orden en que el SGP lo pide. */
  faltantes: readonly string[];
  /** Estado al que llegaría si cerrara ahora. */
  resultado: EstadoPractica.CERTIFICADA | EstadoPractica.REPROBADA | null;
}

const EN_PRACTICA: readonly EstadoPractica[] = [EstadoPractica.ACTIVA, EstadoPractica.FINALIZADA];

export class CierreDomainService {
  evaluar(practica: Practica, condiciones: CondicionesCierre): EstadoCierre {
    const documentosAprobados = condiciones.porcentajeAprobado >= 100;
    const evaluaTuProceso = condiciones.evaluaTuProcesoRespondido;
    const calificacion = condiciones.nota !== null;
    const enPractica = EN_PRACTICA.includes(practica.estado);

    const faltantes: string[] = [];
    if (!enPractica) faltantes.push('La práctica no está en curso');
    if (!documentosAprobados) {
      faltantes.push(`Documentos aprobados: ${condiciones.porcentajeAprobado} % de 100 %`);
    }
    if (!calificacion) faltantes.push('El docente no ha registrado la calificación');

    const puedeCerrar = faltantes.length === 0;
    return {
      documentosAprobados, evaluaTuProceso, calificacion, enPractica, puedeCerrar, faltantes,
      resultado: !calificacion ? null
        : (condiciones.nota as number) >= NOTA_MINIMA_APROBACION
          ? EstadoPractica.CERTIFICADA
          : EstadoPractica.REPROBADA,
    };
  }
}
