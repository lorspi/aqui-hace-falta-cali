/**
 * La entidad de la cuenta (organización · comunidad), guardada al terminar el registro. Solo
 * pone nombre al panel: «Mi organización» / «Mi comunidad» (decisión de Alejandro, 16 de
 * septiembre de 2026). `?entidad=comunidad` la fuerza para verlo sin registrarse.
 */
import { PERFILES } from '../mocks/cuentasMock';
import type { PerfilCuenta } from '../types/cuenta';
import type { Language } from '../i18n/translations';

const CLAVE = 'rd-entidad';

export function guardarEntidad(perfil: PerfilCuenta): void {
  if (perfil === 'rapida') return;
  try {
    localStorage.setItem(CLAVE, perfil);
  } catch {
    /* sin almacenamiento */
  }
}

export type TipoCuentaResuelta = 'liderazgo' | 'organizacion' | 'persona';

export interface CuentaResueltaInput {
  profile?: {
    role?: string | null;
    profile_type?: string | null;
    community_type?: string | null;
    moderator_community_collective?: string | null;
    organization?: string | null;
    full_name?: string | null;
  } | null;
  org?: {
    org_name?: string | null;
    name?: string | null;
    organization_type?: string | null;
  } | null;
  userMetadata?: Record<string, any> | null;
  fallbackProfileType?: string | null;
}

const CLAVE_VERIFICACION = 'rd-verificacion';

export function limpiarEntidad(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(CLAVE);
    localStorage.removeItem(CLAVE_VERIFICACION);
  } catch {
    /* sin almacenamiento */
  }
}

function normalizarTextoTipo(valor?: string | null): string {
  return (valor ?? '')
    .toString()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

const TOKENS_TIPO_COMUNIDAD = [
  'comun',
  'junta',
  'barrio',
  'vereda',
  'corregimiento',
  'cabildo',
  'resguardo',
  'asentamiento',
  'sector afectado',
  'albergue',
  'lider',
];

/**
 * Determina si un `organization_type` o etiqueta de entidad corresponde a una Comunidad / Liderazgo.
 * Incluye los 5 valores oficiales de `TIPOS_COM` y variantes legacy (`junta_vecinal`, `JAC ...`).
 */
export function esTipoComunidad(orgType?: string | null): boolean {
  const norm = normalizarTextoTipo(orgType);
  if (!norm) return false;
  if (norm === 'jac' || norm.startsWith('jac ')) return true;
  return TOKENS_TIPO_COMUNIDAD.some((token) => norm.includes(token));
}

function clasificarMetadataOFallback(
  userMetadata?: Record<string, any> | null,
  fallbackProfileType?: string | null
): TipoCuentaResuelta {
  const metaRole = normalizarTextoTipo(userMetadata?.role);
  const metaProf = normalizarTextoTipo(userMetadata?.profile_type || userMetadata?.profileType);
  const metaComType = normalizarTextoTipo(userMetadata?.community_type);
  const metaOrgType = normalizarTextoTipo(userMetadata?.organization_type);
  const fb = normalizarTextoTipo(fallbackProfileType);

  if (
    metaRole === 'lider' ||
    metaRole === 'liderazgo' ||
    metaRole === 'comunidad' ||
    metaProf === 'liderazgo' ||
    metaProf === 'lider' ||
    metaProf === 'comunidad' ||
    metaProf === 'junta_vecinal' ||
    Boolean(metaComType) ||
    esTipoComunidad(metaOrgType) ||
    fb === 'liderazgo' ||
    fb === 'lider' ||
    fb === 'comunidad'
  ) {
    return 'liderazgo';
  }

  if (
    metaRole === 'entidad_profesional' ||
    metaRole === 'organizacion' ||
    metaProf === 'organizacion' ||
    metaProf === 'entidad_profesional' ||
    fb === 'organizacion' ||
    fb === 'entidad_profesional'
  ) {
    return 'organizacion';
  }

  return 'persona';
}

/**
 * Fuente única de verdad para resolver el tipo de cuenta de un usuario.
 * Prioriza datos reales de BD (`profile` y `org`) y solo cae a `userMetadata` / `fallbackProfileType`
 * cuando `profile` aún no fue cargado (`null`/`undefined`).
 */
export function resolverTipoCuenta(input: CuentaResueltaInput): TipoCuentaResuelta {
  const { profile, org, userMetadata, fallbackProfileType } = input;

  if (profile) {
    const pRole = normalizarTextoTipo(profile.role);
    const pType = normalizarTextoTipo(profile.profile_type);
    const pComType = normalizarTextoTipo(profile.community_type);

    if (
      pRole === 'lider' ||
      pRole === 'liderazgo' ||
      pRole === 'comunidad' ||
      pType === 'liderazgo' ||
      pType === 'lider' ||
      pType === 'comunidad' ||
      pType === 'junta_vecinal' ||
      Boolean(pComType)
    ) {
      return 'liderazgo';
    }
  }

  if (org) {
    return esTipoComunidad(org.organization_type) ? 'liderazgo' : 'organizacion';
  }

  if (profile) {
    const pRole = normalizarTextoTipo(profile.role);
    const pType = normalizarTextoTipo(profile.profile_type);

    if (
      pRole === 'entidad_profesional' ||
      pRole === 'organizacion' ||
      pType === 'organizacion' ||
      pType === 'entidad_profesional'
    ) {
      return 'organizacion';
    }

    return 'persona';
  }

  return clasificarMetadataOFallback(userMetadata, fallbackProfileType);
}

export function tieneAccesoPanelEntidad(input: CuentaResueltaInput): boolean {
  return resolverTipoCuenta(input) !== 'persona';
}

export function perfilCuentaDesdeTipo(tipo: TipoCuentaResuelta): Exclude<PerfilCuenta, 'rapida'> {
  if (tipo === 'liderazgo') return 'liderazgo';
  if (tipo === 'organizacion') return 'organizacion';
  return 'individual';
}

export function entidadGuardada(search = '', guardado: string | null = null): Exclude<PerfilCuenta, 'rapida'> {
  const forzada = new URLSearchParams(search).get('entidad');
  if (forzada === 'comunidad' || forzada === 'liderazgo') return 'liderazgo';
  if (forzada === 'individual' || forzada === 'persona') return 'individual';
  if (forzada === 'organizacion') return 'organizacion';
  if (guardado === 'individual') return 'individual';
  return guardado === 'liderazgo' ? 'liderazgo' : 'organizacion';
}

export function entidadActual(): Exclude<PerfilCuenta, 'rapida'> {
  try {
    return entidadGuardada(window.location.search, localStorage.getItem(CLAVE));
  } catch {
    return 'organizacion';
  }
}

/** «Mi organización» o «Mi comunidad», según la entidad. */
export function nombrePanel(perfil: Exclude<PerfilCuenta, 'rapida'> = entidadActual()): string {
  return PERFILES.find((p) => p.id === perfil)?.panel ?? 'Mi organización';
}

export type EstadoVerificacionCuenta = 'sin' | 'revision' | 'verificada' | 'rechazada';

export function guardarVerificacion(estado: EstadoVerificacionCuenta): void {
  try {
    localStorage.setItem(CLAVE_VERIFICACION, estado);
  } catch {
    /* sin almacenamiento */
  }
}

export function verificacionActual(): EstadoVerificacionCuenta {
  const entidad = entidadActual();
  if (entidad === 'individual') return 'sin';
  try {
    const v = localStorage.getItem(CLAVE_VERIFICACION);
    if (v === 'sin' || v === 'revision' || v === 'verificada' || v === 'rechazada') {
      return v;
    }
  } catch {
    /* fallback */
  }
  // En la sesión demo predeterminada de organización/comunidad arranca verificada
  return 'verificada';
}

/**
 * Regla de oro: una publicación sale verificada por defecto si y solo si la entidad que la publica
 * está verificada manualmente por el equipo de RaDAR.
 * Los perfiles individuales nunca salen verificados por defecto (salen como reportes ciudadanos).
 */
export function publicacionSaleVerificada(): boolean {
  const entidad = entidadActual();
  if (entidad === 'individual') return false;
  return verificacionActual() === 'verificada';
}

const DICCIONARIO_ROLES: Record<Language, Record<string, string>> = {
  es: {
    entidad_profesional: 'Entidad profesional',
    organizacion: 'Organización',
    voluntario: 'Voluntario / Donante',
    moderador: 'Moderador',
    regular: 'Usuario regular',
    admin: 'Administrador',
    administrador: 'Administrador',
    rescatista: 'Rescatista / Operativo',
    acopio: 'Centro de acopio',
    lider: 'Líder comunitario',
    liderazgo: 'Comunidad / Liderazgo',
    persona: 'Persona natural',
    ciudadano: 'Ciudadano',
  },
  en: {
    entidad_profesional: 'Professional entity',
    organizacion: 'Organization',
    voluntario: 'Volunteer / Donor',
    moderador: 'Moderator',
    regular: 'Regular user',
    admin: 'Administrator',
    administrador: 'Administrator',
    rescatista: 'Rescuer / Field Operator',
    acopio: 'Collection Center',
    lider: 'Community Leader',
    liderazgo: 'Community / Leadership',
    persona: 'Natural person',
    ciudadano: 'Citizen',
  },
  pt: {
    entidad_profesional: 'Entidade profissional',
    organizacion: 'Organização',
    voluntario: 'Voluntário / Doador',
    moderador: 'Moderador',
    regular: 'Usuário regular',
    admin: 'Administrador',
    administrador: 'Administrador',
    rescatista: 'Socorrista / Operacional',
    acopio: 'Centro de coleta',
    lider: 'Líder comunitário',
    liderazgo: 'Comunidade / Liderança',
    persona: 'Pessoa física',
    ciudadano: 'Cidadão',
  },
  fr: {
    entidad_profesional: 'Entité professionnelle',
    organizacion: 'Organisation',
    voluntario: 'Bénévole / Donateur',
    moderador: 'Modérateur',
    regular: 'Utilisateur régulier',
    admin: 'Administrateur',
    administrador: 'Administrateur',
    rescatista: 'Secouriste / Opérationnel',
    acopio: 'Centre de collecte',
    lider: 'Leader communautaire',
    liderazgo: 'Communauté / Leadership',
    persona: 'Personne physique',
    ciudadano: 'Citoyen',
  },
};

/**
 * Traduce y formatea roles técnicos de base de datos a texto legible para el usuario.
 */
export function formatearRol(rol?: string, lang: Language = 'es'): string {
  if (!rol) return '';
  const clave = rol.trim().toLowerCase();
  const dic = DICCIONARIO_ROLES[lang] || DICCIONARIO_ROLES.es;
  if (dic[clave]) {
    return dic[clave];
  }

  // Si tiene guiones bajos técnicos, formatearlo limpiamente
  if (clave.includes('_')) {
    return clave
      .split('_')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }

  // Si ya es un texto sin guiones (ej. 'Miembro', 'Administrador'), mantenerlo tal cual
  return rol;
}

const DICCIONARIO_DOCUMENTOS: Record<Language, Record<string, string>> = {
  es: {
    tarjeta_identidad: 'Tarjeta de identidad',
    cedula: 'Cédula de ciudadanía',
    cedula_ciudadania: 'Cédula de ciudadanía',
    cedula_extranjeria: 'Cédula de extranjería',
    pasaporte: 'Pasaporte',
    ppt_pep: 'PPT / PEP',
    nit: 'NIT',
  },
  en: {
    tarjeta_identidad: 'Identity card',
    cedula: 'Citizenship ID',
    cedula_ciudadania: 'Citizenship ID',
    cedula_extranjeria: 'Foreigner ID',
    pasaporte: 'Passport',
    ppt_pep: 'PPT / PEP',
    nit: 'Tax ID (NIT)',
  },
  pt: {
    tarjeta_identidad: 'Carteira de identidade',
    cedula: 'Cédula de cidadania',
    cedula_ciudadania: 'Cédula de cidadania',
    cedula_extranjeria: 'Cédula de estrangeiro',
    pasaporte: 'Passaporte',
    ppt_pep: 'PPT / PEP',
    nit: 'NIT (Identificação Fiscal)',
  },
  fr: {
    tarjeta_identidad: "Carte d'identité",
    cedula: 'Carte de citoyenneté',
    cedula_ciudadania: 'Carte de citoyenneté',
    cedula_extranjeria: "Carte de séjour d'étranger",
    pasaporte: 'Passeport',
    ppt_pep: 'PPT / PEP',
    nit: 'Numéro fiscal (NIT)',
  },
};

/**
 * Traduce y formatea tipos de documento técnicos a nombres legibles para personas.
 */
export function formatearTipoDocumento(tipoDoc?: string, lang: Language = 'es'): string {
  if (!tipoDoc) {
    const docDef: Record<Language, string> = {
      es: 'Documento',
      en: 'Document',
      pt: 'Documento',
      fr: 'Document',
    };
    return docDef[lang] || docDef.es;
  }

  const clave = tipoDoc.trim().toLowerCase();
  const dic = DICCIONARIO_DOCUMENTOS[lang] || DICCIONARIO_DOCUMENTOS.es;
  if (dic[clave]) {
    return dic[clave];
  }

  if (clave.includes('_')) {
    return clave
      .split('_')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }

  return tipoDoc;
}
