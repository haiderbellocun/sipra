import { MigrationInterface } from 'typeorm';
import { EsquemaInicial1756000000000 } from './1756000000000-EsquemaInicial';
import {
  RolAplicacionMinimoPrivilegio1756000001000,
} from './1756000001000-RolAplicacionMinimoPrivilegio';
import { CatalogosYEstado1756000002000 } from './1756000002000-CatalogosYEstado';
import { ParametrosOperativos1756000003000 } from './1756000003000-ParametrosOperativos';
import { ModalidadesRealesYEtapas1756000004000 } from './1756000004000-ModalidadesRealesYEtapas';
import { ProcesoBaseSgp1756000005000 } from './1756000005000-ProcesoBaseSgp';
import { FormularioUnicoRegistro1756000006000 } from './1756000006000-FormularioUnicoRegistro';
import { BitacoraYCierre1756000007000 } from './1756000007000-BitacoraYCierre';
import { SolicitudesArl1756000008000 } from './1756000008000-SolicitudesArl';
import { CronogramaYPqrs1756000009000 } from './1756000009000-CronogramaYPqrs';
import { ConsentimientoVersionado1756000010000 } from './1756000010000-ConsentimientoVersionado';
import { ValidacionEps1756000011000 } from './1756000011000-ValidacionEps';
import { EvidenciaEpsOcr1756000012000 } from './1756000012000-EvidenciaEpsOcr';
import { VerificacionEps1756000013000 } from './1756000013000-VerificacionEps';
import { ConsultaAdres1756000014000 } from './1756000014000-ConsultaAdres';
import { MesaEps1756000015000 } from './1756000015000-MesaEps';
import { ResponsableArlPractica1756000016000 } from './1756000016000-ResponsableArlPractica';
import { ValidacionActaIniciacion1756000017000 } from './1756000017000-ValidacionActaIniciacion';
import { MesaActas1756000018000 } from './1756000018000-MesaActas';
import { ValidacionDocumentoEmpresarial1756000019000 } from './1756000019000-ValidacionDocumentoEmpresarial';
import { DecisionHumanaDocumentoEmpresarial1756000020000 } from './1756000020000-DecisionHumanaDocumentoEmpresarial';
import { MotivosDecisionCamara1756000021000 } from './1756000021000-MotivosDecisionCamara';
import { RolesGobiernoOperativo1756000022000 } from './1756000022000-RolesGobiernoOperativo';
import { CargueEstudiantePeriodo1756000023000 } from './1756000023000-CargueEstudiantePeriodo';
import { CartaPresentacionDigital1756000024000 } from './1756000024000-CartaPresentacionDigital';
import { HistoricoSgp1756000025000 } from './1756000025000-HistoricoSgp';
import { HistoricoPreparacionCarga1756000026000 } from './1756000026000-HistoricoPreparacionCarga';
import { HistoricoCorrespondenciaPracticas1756000027000 } from './1756000027000-HistoricoCorrespondenciaPracticas';
import { HistoricoServingAnalitico1756000028000 } from './1756000028000-HistoricoServingAnalitico';
import { DocumentoAutoDevuelto1756000029000 } from './1756000029000-DocumentoAutoDevuelto';
import { ContingenciaS3Inventario1756000030000 } from './1756000030000-ContingenciaS3Inventario';
import { EvaluacionDocumentalS31756000031000 } from './1756000031000-EvaluacionDocumentalS3';
import { EvaluacionS3LecturaOle1756000032000 } from './1756000032000-EvaluacionS3LecturaOle';
import { EvaluacionS3Validacion1756000033000 } from './1756000033000-EvaluacionS3Validacion';
import { EvaluacionS3RescateIa1756000034000 } from './1756000034000-EvaluacionS3RescateIa';
import { CapacitacionDocente1756000035000 } from './1756000035000-CapacitacionDocente';

/**
 * Migraciones declaradas una a una, en orden, igual que las entidades.
 *
 * Un comodín sobre el disco depende de `__dirname`, que cambia en cuanto el
 * código se empaqueta o se copia a otra ruta; una migración que no se encuentra
 * no falla, simplemente no corre, y eso es peor. La lista explícita también
 * deja el orden a la vista.
 */
export const MIGRACIONES: (new () => MigrationInterface)[] = [
  EsquemaInicial1756000000000,
  RolAplicacionMinimoPrivilegio1756000001000,
  CatalogosYEstado1756000002000,
  ParametrosOperativos1756000003000,
  ModalidadesRealesYEtapas1756000004000,
  ProcesoBaseSgp1756000005000,
  FormularioUnicoRegistro1756000006000,
  BitacoraYCierre1756000007000,
  SolicitudesArl1756000008000,
  CronogramaYPqrs1756000009000,
  ConsentimientoVersionado1756000010000,
  ValidacionEps1756000011000,
  EvidenciaEpsOcr1756000012000,
  VerificacionEps1756000013000,
  ConsultaAdres1756000014000,
  MesaEps1756000015000,
  ResponsableArlPractica1756000016000,
  ValidacionActaIniciacion1756000017000,
  MesaActas1756000018000,
  ValidacionDocumentoEmpresarial1756000019000,
  DecisionHumanaDocumentoEmpresarial1756000020000,
  MotivosDecisionCamara1756000021000,
  RolesGobiernoOperativo1756000022000,
  CargueEstudiantePeriodo1756000023000,
  CartaPresentacionDigital1756000024000,
  HistoricoSgp1756000025000,
  HistoricoPreparacionCarga1756000026000,
  HistoricoCorrespondenciaPracticas1756000027000,
  HistoricoServingAnalitico1756000028000,
  DocumentoAutoDevuelto1756000029000,
  ContingenciaS3Inventario1756000030000,
  EvaluacionDocumentalS31756000031000,
  EvaluacionS3LecturaOle1756000032000,
  EvaluacionS3Validacion1756000033000,
  EvaluacionS3RescateIa1756000034000,
  CapacitacionDocente1756000035000,
];
