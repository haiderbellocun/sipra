import { createHash } from 'node:crypto';
import { PeriodoAcademico } from '../src/domain/entities/periodo.entity';
import { EstadoDocumento, TipoDocumento } from '../src/domain/entities/documento.entity';
import { LIMITES_LECTURA_EPS } from '../src/domain/services/lectura-local.domain-service';
import { PdfTrabajador } from '../src/infrastructure/adapters/lectura-local/pdfjs.lector';
import { ESCENARIOS, estudianteDeEscenario } from '../src/infrastructure/persistence/postgres/seeds/escenarios-practicas.datos';
import { construirEscenario, PlanEscenario } from '../src/infrastructure/persistence/postgres/seeds/escenarios-practicas.construccion';
import {
  ARL_SINTETICA, EMISORES_EPS, emisorEmpresa, FORMATO_INSTITUCIONAL, lineasSello, MARCA_METADATOS, MARCA_SIMULACION,
  tieneMarcaSintetica,
} from '../src/infrastructure/persistence/postgres/seeds/documentos-sinteticos';
import {
  DOCUMENTO_EPS_INCONSISTENTE, generarDocumentoEscenario, rutaDocumentoEscenario,
} from '../src/infrastructure/persistence/postgres/seeds/escenarios-practicas.documentos';
import {
  DocumentoRevisado, PracticaRevisada, verificarDocumentos,
} from '../src/infrastructure/persistence/postgres/seeds/escenarios-practicas.verificacion';

/** Mismos periodos y contexto que `escenarios-practicas.spec.ts`. */
const PERIODOS: Record<string, [string, string]> = {
  '2026B': ['2026-04-20', '2026-08-28'], '2026C': ['2026-07-20', '2026-12-04'], '2026D': ['2026-10-19', '2027-02-26'],
  '26V05': ['2026-09-28', '2027-01-15'], '26V06': ['2026-11-16', '2027-03-05'],
  '26P05': ['2026-09-21', '2027-01-08'], '26P06': ['2026-11-09', '2027-02-26'],
};
const AHORA = new Date('2026-12-15T15:00:00.000Z');
const dia = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);
const periodo = (codigo: string): PeriodoAcademico => PeriodoAcademico.desde({
  codigo, nombre: codigo, calendario: 'presencial', fechaInicio: dia(PERIODOS[codigo][0]), fechaFin: dia(PERIODOS[codigo][1]),
  ventanas: {}, jornadasInduccion: [], fechaCargueDocumentos: null, sincronizacionDocentes: false, modalidadesHabilitadas: [],
  activo: true, creadoEn: AHORA, actualizadoEn: AHORA,
});
const planes: PlanEscenario[] = ESCENARIOS.map((e) => construirEscenario(e, {
  ahora: AHORA, periodo: periodo(e.periodo), tutorId: e.conTutor ? '00000000-0000-4000-8000-000000000002' : null,
  decisorId: '00000000-0000-4000-8000-000000000001',
  empresa: { id: '00000000-0000-4000-8000-000000000031', razonSocial: 'Soluciones Logísticas Andinas S.A.S.', nit: '901458772' },
}));
const plan = (codigo: string): PlanEscenario => planes.find((p) => p.definicion.codigo === codigo) as PlanEscenario;

const lector = new PdfTrabajador();
const renderizar = async (pdf: Buffer): Promise<Buffer> => (await lector.renderizar(pdf, 1, LIMITES_LECTURA_EPS)).imagen;
const textoDe = async (pdf: Buffer): Promise<string> =>
  (await lector.extraerTexto(pdf, LIMITES_LECTURA_EPS)).porPagina.map((p) => p.texto).join(' ').replace(/\s+/g, ' ').trim();

const generar = (p: PlanEscenario, d: PlanEscenario['documentos'][number]): Promise<Buffer> => generarDocumentoEscenario({
  definicion: p.definicion, estudiante: estudianteDeEscenario(p.definicion.numero), practica: p.practica, documento: d,
  aprobado: d.estado === EstadoDocumento.APROBADO,
}, renderizar);

/** Todos los documentos de los 20 escenarios, generados una sola vez para la suite. */
const revisados: DocumentoRevisado[] = [];
const practicas: PracticaRevisada[] = planes.map((p) => ({
  codigo: p.definicion.codigo, documentoEstudiante: estudianteDeEscenario(p.definicion.numero).documento,
  modalidad: p.practica.modalidad, responsableArlPractica: p.practica.responsableArlPractica, tipoRemuneracion: p.practica.tipoRemuneracion,
}));
const revisado = (codigo: string, tipo: TipoDocumento, version = 1): DocumentoRevisado =>
  revisados.find((r) => r.codigo === codigo && r.tipo === tipo && r.version === version) as DocumentoRevisado;

beforeAll(async () => {
  for (const p of planes) {
    for (const d of p.documentos) {
      const pdf = await generar(p, d);
      revisados.push({
        id: d.id, codigo: p.definicion.codigo, tipo: d.tipo, version: d.version, estado: d.estado, practicaId: d.practicaId,
        ruta: rutaDocumentoEscenario(d), hash: createHash('sha256').update(pdf).digest('hex'), nombreOriginal: d.nombreOriginal,
        contenido: pdf, texto: await textoDe(pdf),
      });
    }
  }
}, 300_000);

afterAll(async () => { await lector.terminar(); });

describe('Documentos sintéticos institucionales · salvaguardas', () => {
  it('cada documento precargado es un PDF carta de UNA página, con la marca sintética en metadatos y en el pie', () => {
    expect(revisados.length).toBe(planes.reduce((s, p) => s + p.documentos.length, 0));
    for (const r of revisados) {
      const pdf = r.contenido as Buffer;
      expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
      expect(tieneMarcaSintetica(pdf)).toBe(true);
      expect(pdf.includes('/MediaBox [0 0 612 792]', 0, 'latin1')).toBe(true);
      expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(1);
      // El pie se lee en todos los documentos digitales (los escaneos no tienen capa de texto).
      if (r.texto) expect(r.texto).toContain(MARCA_SIMULACION);
    }
  });

  it('determinista: el mismo documento genera exactamente los mismos bytes (también el escaneo degradado)', async () => {
    for (const [codigo, tipo] of [['E07', TipoDocumento.CERTIFICADO_EPS], ['E06', TipoDocumento.CERTIFICADO_EPS], ['E13', TipoDocumento.ACTA_INICIO]] as const) {
      const p = plan(codigo);
      const d = p.documentos.find((x) => x.tipo === tipo) as PlanEscenario['documentos'][number];
      expect((await generar(p, d)).equals(revisado(codigo, tipo).contenido as Buffer)).toBe(true);
    }
  }, 120_000);

  it('emisores ficticios: dominios .example, teléfonos 000, NIT del rango 99999xxxx, sin logos ni marcas reales', () => {
    const emisores = [...Object.values(EMISORES_EPS), ARL_SINTETICA, FORMATO_INSTITUCIONAL, emisorEmpresa('Servicios Empresariales Andinos S.A.S.', '999990090')];
    for (const e of emisores) {
      expect(e.dominio).toMatch(/\.example$/);
      expect(e.telefono).toMatch(/\) 000 /);
      if (e.nit) expect(e.nit).toMatch(/^99999\d{4}$/);
    }
    expect(Object.values(EMISORES_EPS).map((e) => e.nombre)).toEqual(['Salud Andina EPS', 'Bienestar Integral EPS', 'Nueva Vida Salud']);
  });

  it('el QR no apunta a ningún sistema: no hay URL http(s) en el contenido de los documentos', () => {
    for (const r of revisados) expect(r.texto).not.toMatch(/https?:\/\//);
  });

  it('nombres de archivo naturales: sin el código del escenario ni pistas de su situación', () => {
    const nombres = new Set(revisados.map((r) => r.nombreOriginal));
    for (const n of nombres) expect(n).not.toMatch(/E\d{2}|prueba|error|inconsist|vencid|ilegib/i);
    expect(revisado('E07', TipoDocumento.CERTIFICADO_EPS).nombreOriginal).toBe('certificado-afiliacion-2026.pdf');
    expect(revisado('E12', TipoDocumento.ACTA_INICIO).nombreOriginal).toBe('acta-inicio-practica.pdf');
    expect(revisado('E11', TipoDocumento.PLAN_MEJORAMIENTO, 1).nombreOriginal).toBe('plan-mejoramiento-v1.pdf');
    expect(revisado('E11', TipoDocumento.PLAN_MEJORAMIENTO, 2).nombreOriginal).toBe('plan-mejoramiento-v2.pdf');
    expect(revisado('E15', TipoDocumento.FORMATO_SEGUIMIENTO_FINAL).nombreOriginal).toBe('formato-seguimiento-final.pdf');
    expect(revisado('E15', TipoDocumento.CARTA_FINALIZACION).nombreOriginal).toBe('certificacion-finalizacion.pdf');
  });

  it('rutas deterministas en la convención del almacenamiento de la práctica (repetir no duplica archivos)', () => {
    for (const r of revisados) expect(r.ruta).toMatch(new RegExp(`^practicas/${r.practicaId}/${r.tipo}/[0-9a-f]{32}$`));
    expect(new Set(revisados.map((r) => r.ruta)).size).toBe(revisados.length);
    const d = plan('E07').documentos[0];
    expect(rutaDocumentoEscenario(d)).toBe(rutaDocumentoEscenario({ ...d }));
  });

  it('el sello reparte la razón social en dos líneas sin cortar palabras', () => {
    expect(lineasSello('Servicios Empresariales Andinos S.A.S.')).toEqual(['SERVICIOS EMPRESARIALES', 'ANDINOS S.A.S.']);
    expect(lineasSello('Salud Andina EPS')).toEqual(['SALUD ANDINA EPS']);
  });

  it('la marca ASCII de metadatos es la que busca la verificación', () => {
    expect(MARCA_METADATOS).toBe('SIMULACION-SIPRA');
    expect(tieneMarcaSintetica(Buffer.from('%PDF-1.3 sin marca'))).toBe(false);
  });
});

describe('Documentos sintéticos · el contenido cumple el propósito de cada escenario', () => {
  it('E07 coincide con la práctica; E08 muestra otra identificación; E09 lleva la expedición vencida', () => {
    const doc = (c: string) => estudianteDeEscenario(Number(c.slice(1))).documento;
    expect(revisado('E07', TipoDocumento.CERTIFICADO_EPS).texto).toContain(doc('E07'));
    const e08 = revisado('E08', TipoDocumento.CERTIFICADO_EPS).texto;
    expect(e08).toContain(DOCUMENTO_EPS_INCONSISTENTE);
    expect(e08).not.toContain(doc('E08'));
    expect(revisado('E09', TipoDocumento.CERTIFICADO_EPS).texto).toContain('02/03/2026');
  });

  it('ninguna pista de la decisión: los documentos no anuncian error, inconsistencia ni prueba', () => {
    for (const r of revisados) expect(r.texto).not.toMatch(/\b(ERROR|INCONSISTENTE|PRUEBA FALLIDA|DOCUMENTO DE PRUEBA)\b/i);
  });

  it('la EPS leída que guarda la validación es la misma EPS del PDF', () => {
    for (const p of planes) {
      for (const v of p.validacionesEps) {
        const r = revisados.find((x) => x.id === v.documentoId) as DocumentoRevisado;
        if (r.texto) expect(r.texto.toUpperCase()).toContain(String(v.datosExtraidos?.eps));
      }
    }
  });

  it('actas: E12 coincide; E13 cambia el responsable de la ARL; E14 la remuneración', () => {
    expect(revisado('E12', TipoDocumento.ACTA_INICIO).texto).toContain('La organización');
    expect(revisado('E13', TipoDocumento.ACTA_INICIO).texto).toContain('(CUN)');
    expect(plan('E13').practica.responsableArlPractica).toBe('empresa');
    expect(revisado('E14', TipoDocumento.ACTA_INICIO).texto).toContain('No remunerada');
    expect(plan('E14').practica.tipoRemuneracion).toBe('remunerada');
  });

  it('E11: la v1 omite el cronograma (motivo de la devolución) y la v2 lo incluye con la misma identidad', () => {
    const v1 = revisado('E11', TipoDocumento.PLAN_MEJORAMIENTO, 1).texto;
    const v2 = revisado('E11', TipoDocumento.PLAN_MEJORAMIENTO, 2).texto;
    expect(v1).not.toMatch(/CRONOGRAMA/i);
    expect(v2).toMatch(/CRONOGRAMA DE ACTIVIDADES/i);
    const doc = estudianteDeEscenario(11).documento;
    expect(v1).toContain(doc);
    expect(v2).toContain(doc);
  });

  it('E06 (EPS) y E10 (plan) son escaneos degradados: PDF válido, imagen sin capa de texto', () => {
    for (const [c, t] of [['E06', TipoDocumento.CERTIFICADO_EPS], ['E10', TipoDocumento.PLAN_MEJORAMIENTO]] as const) {
      const r = revisado(c, t);
      expect(r.texto).toBe('');
      expect((r.contenido as Buffer).includes('/DCTDecode', 0, 'latin1')).toBe(true);
    }
  });

  it('E15, E16 y E19 tienen el expediente completo con seguimiento final y certificación de finalización', () => {
    for (const c of ['E15', 'E16', 'E19']) {
      expect(revisado(c, TipoDocumento.FORMATO_SEGUIMIENTO_FINAL).texto).toContain('PSO-F012');
      expect(revisado(c, TipoDocumento.CARTA_FINALIZACION).texto).toMatch(/CERTIFICA/);
    }
  });

  it('verificarDocumentos: el conjunto generado pasa todas las comprobaciones', () => {
    expect(verificarDocumentos(revisados, practicas)).toEqual([]);
  });

  it('verificarDocumentos detecta: huella alterada, sin marca, ruta ajena, nombre revelador, duplicado y discrepancia ausente', () => {
    const otro = (codigo: string, tipo: TipoDocumento, cambio: Partial<DocumentoRevisado>) =>
      revisados.map((r) => (r.codigo === codigo && r.tipo === tipo ? { ...r, ...cambio } : r));
    expect(verificarDocumentos(otro('E03', TipoDocumento.CERTIFICADO_ARL, { hash: '0'.repeat(64) }), practicas).join()).toMatch(/huella/);
    expect(verificarDocumentos(otro('E03', TipoDocumento.CERTIFICADO_ARL, { contenido: Buffer.from('%PDF-1.3') }), practicas).join()).toMatch(/sintético/);
    expect(verificarDocumentos(otro('E03', TipoDocumento.CERTIFICADO_ARL, { ruta: 'otra/ruta' }), practicas).join()).toMatch(/ruta/);
    expect(verificarDocumentos(otro('E03', TipoDocumento.CERTIFICADO_ARL, { nombreOriginal: 'E03_ARL_PRUEBA.pdf' }), practicas).join()).toMatch(/delata/);
    expect(verificarDocumentos(otro('E08', TipoDocumento.CERTIFICADO_EPS, { texto: revisado('E07', TipoDocumento.CERTIFICADO_EPS).texto.replace(estudianteDeEscenario(7).documento, estudianteDeEscenario(8).documento) }), practicas).join()).toMatch(/E08/);
    expect(verificarDocumentos(otro('E13', TipoDocumento.ACTA_INICIO, { texto: revisado('E12', TipoDocumento.ACTA_INICIO).texto }), practicas).join()).toMatch(/E13/);
    expect(verificarDocumentos(revisados.filter((r) => !(r.codigo === 'E11' && r.version === 2)), practicas).join()).toMatch(/E11/);
    expect(verificarDocumentos([...revisados, revisados[0]], practicas).join()).toMatch(/duplicad/);
  });
});
