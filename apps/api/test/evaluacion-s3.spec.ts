import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import { vista } from '../src/application/use-cases/contingencia-s3/evaluacion-s3.use-case';
import {
  CATALOGO_TIPOS_S3, carpetaDeSourceRecordId, cedulaRazonable, clasificarPorContenido, clasificarPorNombre, decidirIdentidad, decidirVinculo,
  enmascararIdentificacion, extraerDatosEstructurados, extraerDatosPorTipo, fechasDelTexto, formatoPorFirma, nombreArchivoSeguro, normalizarContenido, prioridadDeTipo,
} from '../src/domain/contingencia-s3/evaluacion-s3';
import type { EjecucionEvaluacion } from '../src/domain/ports/out/evaluacion-s3.port';
import { validarEntorno } from '../src/infrastructure/config/configuracion';
import { CifradorPiiS3 } from '../src/infrastructure/contingencia-s3/cifrador-pii-s3';
import { textoDeOle } from '../src/infrastructure/contingencia-s3/evaluador-contenido-s3';
import { CLAVE_ROLES } from '../src/infrastructure/auth/roles.decorator';
import { ContingenciaS3Controller } from '../src/infrastructure/controllers/contingencia-s3.controller';

/** Evaluación documental S3 (§7.38): reglas puras, cifrado, configuración y autorización. Cédulas 100 % ficticias. */

const md5 = (v: string): string => createHash('md5').update(v).digest('hex');
const SIN = { eps: { tipo: 'no_determinable', motivos: [] }, arl: { tipo: 'no_determinable', motivos: [] } };

describe('Evaluación S3 · carpeta = MD5(source_record_id)', () => {
  it('función determinística: MD5 hex minúsculas del id decimal', () => {
    expect(carpetaDeSourceRecordId('3373')).toBe(md5('3373'));
    expect(carpetaDeSourceRecordId(' 175966 ')).toBe(md5('175966'));
    expect(carpetaDeSourceRecordId('3373')).toMatch(/^[0-9a-f]{32}$/);
  });

  it('vínculo: exacto con una práctica; practica_no_disponible si el MD5 no está en el histórico; unmatched si no es MD5', () => {
    const c = md5('10');
    expect(decidirVinculo(c, [{ sourceRecordId: '10', studentKey: 'a'.repeat(64), hmacKeyVersion: 'v1' }]))
      .toMatchObject({ estado: 'exact', metodo: 'md5_source_record_id', confianza: 'exact', sourceRecordId: '10' });
    expect(decidirVinculo(c, [])).toMatchObject({ estado: 'practica_no_disponible', metodo: 'md5_source_record_id', sourceRecordId: null });
    expect(decidirVinculo('no-es-md5', [])).toMatchObject({ estado: 'unmatched', evidencia: ['IDENTIFICADOR_NO_MD5'] });
    expect(decidirVinculo(c, [{ sourceRecordId: '10', studentKey: 'a'.repeat(64), hmacKeyVersion: 'v1' }, { sourceRecordId: '10', studentKey: 'b'.repeat(64), hmacKeyVersion: 'v1' }]).estado).toBe('ambiguous');
  });
});

describe('Evaluación S3 · formato real, clasificación y prioridad', () => {
  it('formato por firma de bytes (no por extensión)', () => {
    expect(formatoPorFirma(Buffer.from('%PDF-1.7'))).toBe('pdf');
    expect(formatoPorFirma(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpeg');
    expect(formatoPorFirma(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBe('png');
    expect(formatoPorFirma(Buffer.from([0x50, 0x4b, 0x03, 0x04]))).toBe('zip');
    expect(formatoPorFirma(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))).toBe('ole');
    expect(formatoPorFirma(Buffer.from([0x00, 0x01, 0x02]))).toBe('desconocido');
  });

  it('catálogo amplio con otro y no_determinado; nada se descarta', () => {
    const codigos = CATALOGO_TIPOS_S3.map((t) => t.codigo);
    for (const c of ['certificado_eps', 'certificado_arl', 'plan_mejoramiento', 'documento_final_plan_mejoramiento', 'formato_finalizacion', 'plantilla_profesional', 'otro', 'no_determinado']) {
      expect(codigos).toContain(c);
    }
    expect(clasificarPorNombre('IMG_2031', 'jpg').tipo).toBe('no_determinado');
  });

  it('contenido manda sobre el nombre; si no decide, conserva el nombre', () => {
    const porNombre = clasificarPorNombre('Certificado', 'pdf');
    expect(clasificarPorContenido(normalizarContenido('Contrato individual de trabajo entre…'), porNombre, 'contenido_nativo', SIN))
      .toMatchObject({ tipo: 'contrato_laboral', metodo: 'contenido_nativo' });
    expect(clasificarPorContenido(normalizarContenido('texto sin señales'), porNombre, 'ocr_local', SIN)).toBe(porNombre);
    expect(clasificarPorContenido('', porNombre, 'contenido_nativo', { ...SIN, eps: { tipo: 'certificado_eps_probable', motivos: ['eps_sigla'] } }).tipo).toBe('certificado_eps');
    expect(clasificarPorContenido(normalizarContenido('REGISTRO UNICO TRIBUTARIO … PERSONA JURIDICA RAZON SOCIAL'), porNombre, 'contenido_nativo', SIN).tipo).toBe('rut_juridico');
  });

  it('prioridad: identidad primero (EPS, ARL, contrato, laboral, acta)', () => {
    expect(['certificado_eps', 'certificado_arl', 'contrato_laboral', 'certificado_laboral', 'acta_inicio', 'plan_mejoramiento'].map(prioridadDeTipo)).toEqual([1, 2, 3, 4, 5, 7]);
  });
});

describe('Evaluación S3 · datos estructurados e identificación', () => {
  it('solo números ETIQUETADOS y razonables; un NIT nunca es cédula; números sueltos no cuentan', () => {
    const t = normalizarContenido('El trabajador identificado con cédula de ciudadanía No. 1.000.000.101 y la empresa NIT 900.123.456-7. Radicado 20240315.');
    const d = extraerDatosEstructurados(t, 'contrato_laboral', null, null);
    expect(d.candidatos.map((c) => c.numero)).toEqual(['1000000101']);
    expect(d.nits).toEqual(['900123456']);
    expect(extraerDatosEstructurados(normalizarContenido('Número 1000000101 sin etiqueta'), 'otro', null, null).candidatos).toHaveLength(0);
  });

  it('EPS: el documento del afiliado (extractor de SIPRA) es de un titular', () => {
    const d = extraerDatosEstructurados('', 'certificado_eps', { documento: 'C.C. 1000000202', nombre: 'Afiliado Sintético', entidad: 'EPS SANITAS', fecha: '2024-03-01' }, null);
    expect(d.candidatos).toEqual([{ tipo: 'CC', numero: '1000000202', origen: 'eps_afiliado', titular: true }]);
    expect(d).toMatchObject({ eps: 'EPS SANITAS', fechas: ['2024-03-01'], nombreTitular: 'Afiliado Sintético' });
  });

  it('cédula razonable: 6–10 dígitos, sin cero inicial, no repetida', () => {
    expect(['123456', '1000000101'].every(cedulaRazonable)).toBe(true);
    expect(['12345', '01234567', '1111111111', '12345678901'].some(cedulaRazonable)).toBe(false);
  });
});

describe('Evaluación S3 · datos por tipo (nunca inventados)', () => {
  const N = normalizarContenido;
  it('fechas en tres formatos, en orden y sin duplicados', () => {
    expect(fechasDelTexto(N('Bogotá, 15 de marzo de 2024; vence 2024-09-30 y 30/09/2024'))).toEqual(['2024-03-15', '2024-09-30']);
    expect(fechasDelTexto(N('fecha 45/13/2024 inválida'))).toEqual([]);
  });
  it('contrato: tipo, inicio y finalización; lo ausente es null', () => {
    const d = extraerDatosPorTipo(N('CONTRATO DE TRABAJO A TÉRMINO FIJO. Fecha de inicio: 01/02/2024. Fecha de terminación: 30/07/2024. EMPRESA SINTÉTICA SAS'), 'contrato_laboral', null).publicos;
    expect(d).toMatchObject({ tipoContrato: 'TERMINO FIJO', inicio: '2024-02-01', finalizacion: '2024-07-30', empresa: 'EMPRESA SINTETICA SAS' });
    expect(extraerDatosPorTipo(N('Contrato sin fechas'), 'contrato_laboral', null).publicos).toMatchObject({ inicio: null, finalizacion: null, tipoContrato: null });
  });
  it('EPS: la fecha es la de expedición del extractor de SIPRA; sin ella, null (nunca «la primera fecha» del documento)', () => {
    expect(extraerDatosPorTipo(N('Fecha de nacimiento 1999-05-01. Afiliado desde 2015-02-01'), 'certificado_eps', null).publicos['fecha']).toBeNull();
    expect(extraerDatosPorTipo(N('texto'), 'certificado_eps', { fechaExpedicion: '2024-03-01' }).publicos['fecha']).toBe('2024-03-01');
    expect(extraerDatosPorTipo(N('Afiliado desde 2015-02-01'), 'certificado_arl', null, '2024-02-15').publicos['fecha']).toBe('2024-02-15');
  });
  it('ARL, certificado laboral, plan, seguimiento y evaluación', () => {
    expect(extraerDatosPorTipo(N('Clase de riesgo: III. Estado: ACTIVO. Fecha de afiliación 2024-02-15'), 'certificado_arl', null).publicos)
      .toMatchObject({ claseRiesgo: 'III', estado: 'ACTIVO', fecha: '2024-02-15' });
    expect(extraerDatosPorTipo(N('Desempeñando el cargo de AUXILIAR CONTABLE, desde el 1 de febrero de 2024 hasta el 30 de julio de 2024. Funciones: …'), 'certificado_laboral_funciones', null).publicos)
      .toMatchObject({ cargo: 'AUXILIAR CONTABLE', desde: '2024-02-01', hasta: '2024-07-30', conFunciones: true });
    expect(extraerDatosPorTipo(N('Documento final. Estado: CUMPLIDO. Seguimiento'), 'documento_final_plan_mejoramiento', null).publicos)
      .toMatchObject({ tipoPlan: 'documento_final', estado: 'CUMPLIDO', conSeguimiento: true, conDocumentoFinal: true });
    expect(extraerDatosPorTipo(N('Segundo seguimiento. Fecha: 10/05/2024'), 'formato_seguimiento', null).publicos).toMatchObject({ etapa: 'SEGUNDO', fecha: '2024-05-10' });
    expect(extraerDatosPorTipo(N('Evaluación final. Calificación final: 4,6'), 'evaluacion_desempeno', null).publicos).toMatchObject({ resultado: 4.6 });
  });
  it('razón social de persona natural va cifrada (privados), nunca en claro', () => {
    const d = extraerDatosPorTipo(N('Empleador: JUAN PEREZ SINTETICO  NIT 79000000'), 'certificado_laboral', null);
    expect(d.publicos.empresa).toBeNull();
    expect(d.privados.empresa).toBe('JUAN PEREZ SINTETICO');
  });
  it('DOC/XLS/PPT binario: texto por bytes (UTF-16LE y 8 bits), sin interpretar el formato', () => {
    const utf16 = Buffer.from('CONTRATO DE APRENDIZAJE SINTETICO', 'utf16le');
    const ole = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0]), utf16, Buffer.alloc(10), Buffer.from('Fecha de inicio 01/02/2024', 'latin1')]);
    const t = textoDeOle(ole);
    expect(t).toContain('CONTRATO DE APRENDIZAJE SINTETICO');
    expect(t).toContain('Fecha de inicio 01/02/2024');
  });
});

describe('Evaluación S3 · regla de confianza de la cédula', () => {
  const ev = (objetoId: string, numeroHmac: string, o: { sha?: string; titular?: boolean; multiple?: boolean } = {}) =>
    ({ objetoId, sha256: o.sha ?? objetoId, numeroHmac, titular: o.titular ?? false, multiple: o.multiple ?? false });

  it('exact: dos documentos independientes coinciden (con titular)', () => {
    expect(decidirIdentidad([ev('eps', 'A', { titular: true }), ev('arl', 'A', { titular: true })])).toMatchObject({ estado: 'exact', numeroHmac: 'A' });
  });
  it('dos COPIAS del mismo archivo no son independientes → probable', () => {
    expect(decidirIdentidad([ev('e1', 'A', { sha: 'x', titular: true }), ev('e2', 'A', { sha: 'x', titular: true })]).estado).toBe('probable');
  });
  it('probable: un solo titular sin contradicción', () => {
    expect(decidirIdentidad([ev('eps', 'A', { titular: true })])).toMatchObject({ estado: 'probable', numeroHmac: 'A' });
  });
  it('ambiguous: titulares distintos o empate; contrato con varias personas solo no basta', () => {
    expect(decidirIdentidad([ev('eps', 'A', { titular: true }), ev('arl', 'B', { titular: true })])).toMatchObject({ estado: 'ambiguous', numeroHmac: null });
    expect(decidirIdentidad([ev('c', 'A', { multiple: true }), ev('c', 'B', { multiple: true })]).estado).toBe('ambiguous');
  });
  it('el titular manda sobre el representante del contrato', () => {
    expect(decidirIdentidad([ev('eps', 'A', { titular: true }), ev('arl', 'A', { titular: true }), ev('c', 'A', { multiple: true }), ev('c', 'R', { multiple: true })]))
      .toMatchObject({ estado: 'exact', numeroHmac: 'A' });
  });
  it('unmatched: sin identificaciones', () => {
    expect(decidirIdentidad([]).estado).toBe('unmatched');
  });
  it('enmascarado como el resto de SIPRA', () => {
    expect(enmascararIdentificacion('1000000101')).toBe('••••••0101');
    expect(nombreArchivoSeguro('EPS 1000000101.pdf')).toBe('EPS ••••0101.pdf');
  });
});

describe('Evaluación S3 · cifrado de PII', () => {
  const c = CifradorPiiS3.desdeBase64(CifradorPiiS3.nuevaClave());
  it('AES-256-GCM: ida y vuelta, IV aleatorio y detección de manipulación', () => {
    const a = c.cifrar('1000000101');
    expect(a.toString('latin1')).not.toContain('1000000101');
    expect(c.descifrar<string>(a)).toBe('1000000101');
    expect(c.cifrar('1000000101').equals(a)).toBe(false);
    const mal = Buffer.from(a); mal[mal.length - 1] ^= 1;
    expect(() => c.descifrar(mal)).toThrow();
  });
  it('HMAC estable para buscar; distinto con otra clave; clave obligatoria de 32 bytes', () => {
    expect(c.hmacIdentificacion('1000000101')).toBe(c.hmacIdentificacion('1000000101'));
    expect(CifradorPiiS3.desdeBase64(CifradorPiiS3.nuevaClave()).hmacIdentificacion('1000000101')).not.toBe(c.hmacIdentificacion('1000000101'));
    expect(() => CifradorPiiS3.desdeBase64(undefined)).toThrow(/no está definida/);
    expect(() => CifradorPiiS3.desdeBase64(Buffer.alloc(16).toString('base64'))).toThrow(/32 bytes/);
  });
});

describe('Evaluación S3 · vista, configuración y autorización', () => {
  it('porcentaje = evaluados / total; indeterminado al descubrir; sin tokens ni keys', () => {
    const e = { estado: 'evaluando', etapa: 'evaluando', totalObjetos: 1071615, documentosEvaluados: 348241, documentosNoSoportados: 0, documentosContenido: 0,
      documentosIlegibles: 0, documentosError: 0, duracionEvaluacionMs: 0, segundosEvaluacion: 0, carpetasEvaluadas: 0, validacionesTerminales: 107161, conteoToken: 'tok', inventarioUltimaClave: 'docs/x' } as unknown as EjecucionEvaluacion;
    const v = vista(e);
    expect(v).toMatchObject({ porcentaje: 32.5, etapaNumero: 2, etapaRotulo: 'Procesando documentos', documentosPendientes: 723374 });
    expect(v.porcentajeValidacion).toBe(10);
    expect(JSON.stringify(v)).not.toMatch(/"tok"|docs\/x/);
    expect(vista({ ...e, estado: 'descubriendo', etapa: 'descubriendo', totalObjetos: null }).porcentaje).toBeNull();
  });

  it('configuración: clave de PII de 32 bytes; concurrencia y OCR acotados', () => {
    const BASE = { SIPRA_AMBIENTE: 'dev', AUTH_MODO: 'abierto', AUTH_ABIERTO_CONFIRMADO: 'true', JWT_SECRETO: 'secreto-de-pruebas-con-al-menos-treinta-y-dos-caracteres',
      DB_HOST: 'localhost', DB_USER: 'sipra', DB_PASSWORD: 'sipra', DB_NAME: 'sipra' };
    const c = validarEntorno(BASE);
    expect([c.CONTINGENCIA_S3_CONCURRENCIA, c.CONTINGENCIA_S3_OCR_CONCURRENCIA, c.CONTINGENCIA_S3_OCR_MAX_PAGINAS]).toEqual([4, 2, 2]);
    expect(() => validarEntorno({ ...BASE, CONTINGENCIA_S3_CLAVE_PII: Buffer.alloc(8).toString('base64') })).toThrow(/CONTINGENCIA_S3_CLAVE_PII/);
    expect(() => validarEntorno({ ...BASE, CONTINGENCIA_S3_CONCURRENCIA: '50' })).toThrow(/CONTINGENCIA_S3_CONCURRENCIA/);
    expect(validarEntorno({ ...BASE, CONTINGENCIA_S3_CLAVE_PII: CifradorPiiS3.nuevaClave() }).CONTINGENCIA_S3_CLAVE_PII).toBeDefined();
  });

  it('todas las rutas exigen el rol administrador («Administrador institucional»)', () => {
    const proto = ContingenciaS3Controller.prototype as unknown as Record<string, object>;
    for (const r of ['estado', 'iniciar', 'pausar', 'reanudar', 'cancelar', 'reintentarErrores', 'carpetas', 'buscarPorDocumento', 'carpeta', 'identidad', 'objetos']) {
      expect(Reflect.getMetadata(CLAVE_ROLES, proto[r])).toEqual(['administrador']);
    }
  });

  it('la evaluación no referencia operaciones de escritura en S3 ni servicios de IA externos', () => {
    const archivos = ['src/application/use-cases/contingencia-s3/evaluacion-s3.use-case.ts', 'src/domain/contingencia-s3/evaluacion-s3.ts',
      'src/infrastructure/adapters/persistence/postgres/evaluacion-s3.adapter.ts', 'src/infrastructure/contingencia-s3/trabajador-evaluacion-s3.ts',
      'src/infrastructure/contingencia-s3/evaluador-contenido-s3.ts', 'src/infrastructure/contingencia-s3/cifrador-pii-s3.ts',
      'src/infrastructure/controllers/contingencia-s3.controller.ts', 'herramientas/evaluacion-s3.ts'];
    for (const f of archivos) {
      const s = readFileSync(join(__dirname, '..', f), 'utf8');
      expect(s).not.toMatch(/\b(PutObject|DeleteObjects?|CopyObject|UploadPart|MultipartUpload|PutObjectAcl|lib-storage)\b/);
      expect(s).not.toMatch(/openai|anthropic|gemini|generativelanguage|vision\.googleapis|textract/i);
    }
  });
});
