import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const store: Record<string, string> = {};
const mockLocalStorage = {
  getItem: (key: string) => store[key] ?? null,
  setItem: (key: string, value: string) => {
    store[key] = value;
  },
  removeItem: (key: string) => {
    delete store[key];
  },
  clear: () => {
    for (const k of Object.keys(store)) {
      delete store[k];
    }
  },
};

(globalThis as any).localStorage = mockLocalStorage;

import {
  esTipoComunidad,
  perfilCuentaDesdeTipo,
  resolverTipoCuenta,
  tieneAccesoPanelEntidad,
} from '../../src/utils/cuenta';
import {
  clearStoredAuthUser,
  getStoredAuthUser,
  saveStoredAuthUser,
} from '../../src/utils/session';
import { TIPOS_COM, TIPOS_ORG } from '../../src/mocks/cuentasMock';

const ROOT = resolve(__dirname, '../..');
const readRepoFile = (rel: string) => readFileSync(resolve(ROOT, rel), 'utf-8');

describe('Clasificación única de cuentas (esTipoComunidad / resolverTipoCuenta / tieneAccesoPanelEntidad)', () => {
  it('reconoce todos los TIPOS_COM oficiales y variantes legacy como comunidad', () => {
    for (const tipo of TIPOS_COM) {
      expect(esTipoComunidad(tipo)).toBe(true);
    }
    expect(esTipoComunidad('Junta de acción comunal')).toBe(true);
    expect(esTipoComunidad('junta_vecinal')).toBe(true);
    expect(esTipoComunidad('JAC Barrio San Francisco')).toBe(true);
    expect(esTipoComunidad('Comunidad / Liderazgo')).toBe(true);
  });

  it('NO clasifica los TIPOS_ORG ni tipos de organización legacy como comunidad', () => {
    for (const tipo of TIPOS_ORG) {
      expect(esTipoComunidad(tipo)).toBe(false);
    }
    expect(esTipoComunidad('ONG')).toBe(false);
    expect(esTipoComunidad('ong_personas')).toBe(false);
    expect(esTipoComunidad('bomberos_defensa_civil')).toBe(false);
    expect(esTipoComunidad('municipalidad_gobierno')).toBe(false);
    expect(esTipoComunidad('')).toBe(false);
    expect(esTipoComunidad(null)).toBe(false);
  });

  it('clasifica comunidad sin fila en organizations (caso intimarte.co) como liderazgo con acceso al panel', () => {
    const input = {
      profile: {
        role: 'lider',
        profile_type: 'liderazgo',
        community_type: 'Barrio o comuna',
      },
      org: null,
    };
    expect(resolverTipoCuenta(input)).toBe('liderazgo');
    expect(tieneAccesoPanelEntidad(input)).toBe(true);
    expect(perfilCuentaDesdeTipo(resolverTipoCuenta(input))).toBe('liderazgo');
  });

  it('clasifica comunidad con Vereda o corregimiento en organizations (caso Andinápolis) como liderazgo y nunca organizacion', () => {
    const input = {
      profile: {
        role: 'lider',
        profile_type: 'liderazgo',
        community_type: 'Vereda o corregimiento',
      },
      org: {
        org_name: 'Andinápolis',
        organization_type: 'Vereda o corregimiento',
      },
    };
    expect(resolverTipoCuenta(input)).toBe('liderazgo');
    expect(tieneAccesoPanelEntidad(input)).toBe(true);
  });

  it('clasifica organización legacy con profile_type="persona" pero role="entidad_profesional" y fila org como organizacion', () => {
    const input = {
      profile: {
        role: 'entidad_profesional',
        profile_type: 'persona',
      },
      org: {
        org_name: 'Test Federico Posada GOBIERNO',
        organization_type: 'ong_personas',
      },
    };
    expect(resolverTipoCuenta(input)).toBe('organizacion');
    expect(tieneAccesoPanelEntidad(input)).toBe(true);
  });

  it('clasifica organización creada con bug previo (role="voluntario", profile_type="organizacion") como organizacion', () => {
    const input = {
      profile: {
        role: 'voluntario',
        profile_type: 'organizacion',
      },
      org: null,
    };
    expect(resolverTipoCuenta(input)).toBe('organizacion');
    expect(tieneAccesoPanelEntidad(input)).toBe(true);
  });

  it('clasifica staff sin entidad (caso nodoaid ADMIN/moderador con profile_type="persona") como persona sin panel entidad', () => {
    const adminInput = {
      profile: { role: 'ADMIN', profile_type: 'persona' },
      org: null,
    };
    const modInput = {
      profile: { role: 'moderador', profile_type: 'persona' },
      org: null,
    };
    expect(resolverTipoCuenta(adminInput)).toBe('persona');
    expect(tieneAccesoPanelEntidad(adminInput)).toBe(false);
    expect(resolverTipoCuenta(modInput)).toBe('persona');
    expect(tieneAccesoPanelEntidad(modInput)).toBe(false);
  });

  it('permite que un staff con organización propia resuelva a organizacion', () => {
    const staffWithOrg = {
      profile: { role: 'moderador', profile_type: 'persona' },
      org: { org_name: 'Fundación Aliada', organization_type: 'Fundación' },
    };
    expect(resolverTipoCuenta(staffWithOrg)).toBe('organizacion');
    expect(tieneAccesoPanelEntidad(staffWithOrg)).toBe(true);
  });

  it('clasifica ciudadano normal como persona sin acceso al panel entidad', () => {
    const ciudadano = {
      profile: { role: 'voluntario', profile_type: 'persona' },
      org: null,
      userMetadata: { profile_type: 'organizacion' }, // No debe sobreescribir DB real
    };
    expect(resolverTipoCuenta(ciudadano)).toBe('persona');
    expect(tieneAccesoPanelEntidad(ciudadano)).toBe(false);
    expect(perfilCuentaDesdeTipo('persona')).toBe('individual');
  });
});

describe('Limpieza y fusión de sesión en session.ts', () => {
  beforeEach(() => {
    mockLocalStorage.clear();
  });

  it('clearStoredAuthUser limpia rd-entidad y rd-verificacion además de ahf_auth_user y ahf_admin_*', () => {
    saveStoredAuthUser({ id: 'u-1', name: 'Org X', profile_type: 'organizacion' });
    mockLocalStorage.setItem('ahf_admin_token', 'tok');
    mockLocalStorage.setItem('ahf_admin_user', JSON.stringify({ id: 'u-1', role: 'ADMIN' }));
    mockLocalStorage.setItem('rd-entidad', 'organizacion');
    mockLocalStorage.setItem('rd-verificacion', 'verificada');

    clearStoredAuthUser();

    expect(mockLocalStorage.getItem('ahf_auth_user')).toBeNull();
    expect(mockLocalStorage.getItem('ahf_admin_token')).toBeNull();
    expect(mockLocalStorage.getItem('ahf_admin_user')).toBeNull();
    expect(mockLocalStorage.getItem('rd-entidad')).toBeNull();
    expect(mockLocalStorage.getItem('rd-verificacion')).toBeNull();
  });

  it('getStoredAuthUser preserva profile_type y org_name cuando ahf_auth_user y ahf_admin_user pertenecen al mismo id', () => {
    saveStoredAuthUser({
      id: 'staff-org-1',
      name: 'Ana Staff',
      role: 'ADMIN',
      profile_type: 'organizacion',
      org_name: 'Fundación Staff',
    });
    mockLocalStorage.setItem('ahf_admin_token', 'tok-123');
    mockLocalStorage.setItem(
      'ahf_admin_user',
      JSON.stringify({ id: 'staff-org-1', name: 'Ana Staff', role: 'ADMIN' })
    );

    const stored = getStoredAuthUser();
    expect(stored?.id).toBe('staff-org-1');
    expect(stored?.role).toBe('ADMIN');
    expect(stored?.profile_type).toBe('organizacion');
    expect(stored?.org_name).toBe('Fundación Staff');
  });
});

describe('Contratos anti-regresión en PanelPage, RadarPage, Shell, RegistroPage, App y SQL', () => {
  it('PanelPage consulta fetchUserProfile y resolverTipoCuenta antes de redirigir a /mi-actividad y no sobreescribe comunidades', () => {
    const panelSrc = readRepoFile('src/pages/panel/PanelPage.tsx');
    expect(panelSrc).toContain('fetchUserProfile(activeUser.id)');
    expect(panelSrc).toContain('resolverTipoCuenta(');
    expect(panelSrc).toContain('else if (esEntidadValida)');
    expect(panelSrc).toContain('else if (!esStaffAprobado && !esModoDemo)');
    expect(panelSrc).not.toContain("stored?.profile_type !== 'organizacion'");
  });

  it('RadarPage usa resolverTipoCuenta y no fuerza organizacion sobre liderazgo', () => {
    const radarSrc = readRepoFile('src/pages/radar/RadarPage.tsx');
    expect(radarSrc).toContain('resolverTipoCuenta(');
    expect(radarSrc).not.toContain("usuarioEfectivo.profile_type !== 'organizacion'");
  });

  it('Shell selecciona profile_type en checkUser y no filtra rd-entidad a usuarios logueados', () => {
    const shellSrc = readRepoFile('src/components/ui/Shell.tsx');
    expect(shellSrc).toContain('profile_type, community_type');
    expect(shellSrc).toContain("(!estaLogueado && entidadStorage === 'organizacion')");
    expect(shellSrc).toContain('resolverTipoCuenta(');
  });

  it('RegistroPage asigna role "entidad_profesional" al registrar organizaciones', () => {
    const registroSrc = readRepoFile('src/pages/registro/RegistroPage.tsx');
    expect(registroSrc).toMatch(/if \(e\.perfil === 'organizacion'\)[\s\S]{0,400}role:\s*'entidad_profesional'/);
  });

  it('App.tsx valida coincidencia de id antes de reutilizar localStorage en onAuthStateChange', () => {
    const appSrc = readRepoFile('src/App.tsx');
    expect(appSrc).toContain('stored?.id === session.user.id ? stored : null');
    expect(appSrc).toContain('resolverTipoCuenta(');
  });

  it('La migración SQL incluye backfill idempotente de organizations y sincronización de profiles', () => {
    const migSrc = readRepoFile(
      'supabase/migrations/20261130110000_backfill_missing_organizations_and_sync_profile_types.sql'
    );
    expect(migSrc).toContain('INSERT INTO public.organizations');
    expect(migSrc).toContain('ON CONFLICT (user_id) DO NOTHING');
    expect(migSrc).toContain("profile_type = 'organizacion'");
    expect(migSrc).toContain("profile_type = 'liderazgo'");
    expect(migSrc).toContain("role = 'entidad_profesional'");
  });
});
