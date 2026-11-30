import { readFileSync } from 'fs';
import { join } from 'path';
import {
  ContextoValidacion, DocumentoParaValidar, TIPOS_CON_REGLAS, fechaContextual, validarDocumento,
} from '../src/domain/contingencia-s3/validacion-historica-s3';

/** Validación institucional de documentos HISTÓRICOS (§7.39). Datos 100 % sintéticos; HMAC ficticios. */

const PRACTICA = { fechaCreacion: '2022-03-10', fechaInicio: '2022-03-15', fechaFin: '2022-09-15' };
const ctx = (c: Partial<ContextoValidacion> = {}): ContextoValidacion => ({
  practica: PRACTICA, identidad: { estado: 'exact', cedulaHmac: 'H1', objetos: ['otro-doc'] }, diasVigenciaEps: 30, ...c,
});
const doc = (tipo: string, datos: Record<string, unknown>, c: Partial<DocumentoParaValidar> = {}): DocumentoParaValidar => ({
  id: 'doc-1', tipo, estadoProceso: 'procesado', clasificacionMetodo: 'contenido_nativo', clasificacionConfianza: 'alta', datos, identificacionesHmac: ['H1'], ...c,
});
const regla = (r: ReturnType<typeof validarDocumento>, id: string) => r.reglas.find((x) => x.reglaId === id)!;
const EPS_OK = { clasificacionEps: 'certificado_eps_probable', estado: 'ACTIVO', eps: 'EPS SANITAS', regimen: 'CONTRIBUTIVO' };

describe('Validación histórica · vigencia (regla de SIPRA, fecha contextual histórica)', () => {
  it('EPS expedida 8 días antes de la fecha de la práctica → cumple (30 días del parámetro arl.dias_vigencia_eps)', () => {
    const r = validarDocumento(doc('certificado_eps', { ...EPS_OK, fecha: '2022-03-02' }), ctx());
    expect(regla(r, 'vigencia_expedicion')).toMatchObject({ resultado: 'cumple', fechaContextual: '2022-03-10', fuenteFecha: 'practica_sgp.fecha_creacion' });
    expect(r.estado).toBe('cumple');
  });

  it('NUNCA contra la fecha actual: un certificado de 2022 no «vence» por estar en 2026', () => {
    const r = validarDocumento(doc('certificado_eps', { ...EPS_OK, fecha: '2022-03-02' }), ctx());
    expect(regla(r, 'vigencia_expedicion').resultado).toBe('cumple');
    const fuente = readFileSync(join(__dirname, '../src/domain/contingencia-s3/validacion-historica-s3.ts'), 'utf8');
    expect(fuente).not.toMatch(/new Date\(\)|Date\.now\(\)/);
  });

  it('expedida 45 días antes → no_cumple; sin fecha contextual → no_evaluable (nunca no_cumple)', () => {
    expect(regla(validarDocumento(doc('certificado_eps', { ...EPS_OK, fecha: '2022-01-24' }), ctx()), 'vigencia_expedicion').resultado).toBe('no_cumple');
    const sin = regla(validarDocumento(doc('certificado_eps', { ...EPS_OK, fecha: '2022-03-02' }), ctx({ practica: null })), 'vigencia_expedicion');
    expect(sin).toMatchObject({ resultado: 'no_evaluable', detalle: expect.objectContaining({ motivo: 'SIN_FECHA_HISTORICA_CONFIABLE' }) });
  });

  it('expedición POSTERIOR a la fecha de la práctica → no_evaluable (se desconoce la fecha real de presentación)', () => {
    const r = regla(validarDocumento(doc('certificado_eps', { ...EPS_OK, fecha: '2022-05-01' }), ctx()), 'vigencia_expedicion');
    expect(r).toMatchObject({ resultado: 'no_evaluable', detalle: expect.objectContaining({ motivo: 'EXPEDICION_POSTERIOR_A_LA_FECHA_DE_LA_PRACTICA' }) });
  });

  it('fecha contextual: creación del registro; si falta, inicio de la práctica', () => {
    expect(fechaContextual(PRACTICA)).toEqual({ fecha: '2022-03-10', fuente: 'practica_sgp.fecha_creacion' });
    expect(fechaContextual({ ...PRACTICA, fechaCreacion: null })).toEqual({ fecha: '2022-03-15', fuente: 'practica_sgp.fecha_inicio' });
    expect(fechaContextual(null)).toEqual({ fecha: null, fuente: null });
  });

  it('certificado laboral con funciones: 30 días del catálogo institucional', () => {
    const r = validarDocumento(doc('certificado_laboral_funciones', { cargo: 'AUXILIAR', conFunciones: true, fechaExpedicion: '2022-03-01' }), ctx());
    expect(regla(r, 'vigencia_expedicion')).toMatchObject({ resultado: 'cumple', detalle: expect.objectContaining({ fuenteDias: 'catalogo:CRITERIOS_DOCUMENTALES' }) });
    expect(regla(validarDocumento(doc('certificado_laboral_funciones', { cargo: 'X', conFunciones: false }), ctx()), 'funciones').resultado).toBe('no_cumple');
  });
});

describe('Validación histórica · identidad', () => {
  it('coincide / conflicto (revisión, nunca rechazo) / no_evaluable', () => {
    expect(regla(validarDocumento(doc('certificado_eps', EPS_OK), ctx()), 'identidad').resultado).toBe('cumple');
    expect(regla(validarDocumento(doc('certificado_eps', EPS_OK, { identificacionesHmac: ['H9'] }), ctx()), 'identidad').resultado).toBe('requiere_revision');
    expect(regla(validarDocumento(doc('certificado_eps', EPS_OK, { identificacionesHmac: [] }), ctx()), 'identidad').resultado).toBe('no_evaluable');
    expect(regla(validarDocumento(doc('certificado_eps', EPS_OK), ctx({ identidad: { estado: 'ambiguous', cedulaHmac: null, objetos: [] } })), 'identidad').resultado).toBe('no_evaluable');
  });
  it('identidad probable que sale de ESTE mismo documento no se usa para validarlo (circular)', () => {
    const r = regla(validarDocumento(doc('certificado_eps', EPS_OK), ctx({ identidad: { estado: 'probable', cedulaHmac: 'H1', objetos: ['doc-1'] } })), 'identidad');
    expect(r).toMatchObject({ resultado: 'no_evaluable', detalle: expect.objectContaining({ motivo: 'IDENTIDAD_DERIVADA_DE_ESTE_MISMO_DOCUMENTO' }) });
  });
  it('EPS de beneficiario: se marca y, si no aparece la cédula de la práctica, va a revisión', () => {
    const r = regla(validarDocumento(doc('certificado_eps', { ...EPS_OK, tipoAfiliado: 'BENEFICIARIO' }, { identificacionesHmac: ['COTIZANTE'] }), ctx()), 'identidad');
    expect(r).toMatchObject({ resultado: 'requiere_revision', detalle: expect.objectContaining({ beneficiario: true }) });
  });
});

describe('Validación histórica · reglas por tipo (reutilizadas)', () => {
  it('EPS: estado retirado → no_cumple; afiliación oficial (1.6A) no verificable en el histórico', () => {
    const r = validarDocumento(doc('certificado_eps', { ...EPS_OK, estado: 'RETIRADO', fecha: '2022-03-02' }), ctx());
    expect(r.estado).toBe('no_cumple');
    expect(regla(r, 'afiliacion_verificada_oficialmente')).toMatchObject({ resultado: 'no_evaluable', central: false });
  });
  it('estado reportado con la normalización de SIPRA: Activo/Vigente cumplen; «IPS» u otro texto no es un estado (no evaluable)', () => {
    for (const e of ['ACTIVO', 'Activo', 'Vigente']) expect(regla(validarDocumento(doc('certificado_eps', { ...EPS_OK, estado: e }), ctx()), 'estado_afiliacion').resultado).toBe('cumple');
    for (const e of ['Retirado', 'SUSPENDIDO']) expect(regla(validarDocumento(doc('certificado_eps', { ...EPS_OK, estado: e }), ctx()), 'estado_afiliacion').resultado).toBe('no_cumple');
    expect(regla(validarDocumento(doc('certificado_eps', { ...EPS_OK, estado: 'IPS' }), ctx()), 'estado_afiliacion'))
      .toMatchObject({ resultado: 'no_evaluable', detalle: { motivo: 'ESTADO_NO_RECONOCIDO' } });
  });
  it('ARL (decidirArl 1.6A): cobertura no posterior al inicio de la práctica; empresa no aplica', () => {
    const base = { clasificacionArl: 'certificado_arl_probable', arl: 'POSITIVA' };
    expect(validarDocumento(doc('certificado_arl', { ...base, fecha: '2022-03-01' }), ctx()).estado).toBe('cumple');
    expect(regla(validarDocumento(doc('certificado_arl', { ...base, fecha: '2022-04-01' }), ctx()), 'cobertura_antes_del_inicio').resultado).toBe('requiere_revision');
    expect(regla(validarDocumento(doc('certificado_arl', base), ctx()), 'empresa_coherente').resultado).toBe('no_aplica');
  });
  it('RUT: vigencia indefinida (no aplica); tipo de persona y NIT', () => {
    const r = validarDocumento(doc('rut_juridico', { nits: 1 }), ctx());
    expect(r.estado).toBe('cumple');
    expect(regla(r, 'vigencia')).toMatchObject({ resultado: 'no_aplica', detalle: { motivo: 'VIGENCIA_INDEFINIDA_DEL_RUT' } });
    expect(validarDocumento(doc('rut', { nits: 1 }), ctx()).estado).toBe('requiere_revision');
  });
  it('Cámara: estado solo con etiqueta explícita; antigüedad sin política CUN → no aplica', () => {
    expect(validarDocumento(doc('camara_comercio', { estadoMatricula: 'ACTIVA', nits: 1 }), ctx()).estado).toBe('cumple');
    expect(validarDocumento(doc('camara_comercio', { estadoMatricula: 'CANCELADA', nits: 1 }), ctx()).estado).toBe('no_cumple');
    expect(validarDocumento(doc('camara_comercio', { nits: 1 }), ctx()).estado).toBe('no_evaluable');
  });
  it('contrato laboral: la vigencia cubre el periodo de práctica', () => {
    expect(regla(validarDocumento(doc('contrato_laboral', { inicio: '2022-03-01', finalizacion: '2022-12-31' }), ctx()), 'cubre_periodo_practica').resultado).toBe('cumple');
    expect(regla(validarDocumento(doc('contrato_laboral', { inicio: '2022-04-01', finalizacion: '2022-12-31' }), ctx()), 'cubre_periodo_practica').resultado).toBe('no_cumple');
    expect(regla(validarDocumento(doc('contrato_laboral', { inicio: '2022-03-01', tipoContrato: 'TERMINO INDEFINIDO' }), ctx()), 'cubre_periodo_practica').resultado).toBe('cumple');
  });
  it('sin regla institucional → no_aplica; documento no procesado → no_evaluable', () => {
    for (const t of ['plan_mejoramiento', 'formato_seguimiento', 'evaluacion_desempeno', 'manual_funciones', 'otro', 'no_determinado']) {
      expect(TIPOS_CON_REGLAS.has(t)).toBe(false);
      expect(validarDocumento(doc(t, {}), ctx())).toEqual({ estado: 'no_aplica', reglas: [] });
    }
    expect(validarDocumento(doc('certificado_eps', {}, { estadoProceso: 'ilegible' }), ctx()).estado).toBe('no_evaluable');
  });
  it('el detalle de las reglas no lleva cédulas, HMAC de la práctica ni texto', () => {
    const r = validarDocumento(doc('certificado_eps', { ...EPS_OK, fecha: '2022-03-02' }), ctx());
    expect(JSON.stringify(r.reglas)).not.toMatch(/H1|COTIZANTE/);
  });
});
