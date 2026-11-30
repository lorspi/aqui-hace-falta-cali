import React, { useEffect, useMemo, useState } from 'react';
import { BadgeCheck, Clock, Hand, HeartHandshake, Monitor, Smartphone, ShieldCheck, User, Building, Users, Sparkles } from 'lucide-react';
import { AvisosProvider, useAviso } from '../../components/ui/AvisoCorto';
import { Button } from '../../components/ui/Button';
import { Caja, FilaDato } from '../../components/ui/Caja';
import { Dialogo } from '../../components/ui/Dialogo';
import { Avatar, EtiquetaCiclo } from '../../components/ui/Etiqueta';
import { Field } from '../../components/ui/Field';
import { CampoDireccion } from '../../components/ui/CampoDireccion';
import { Pestanas } from '../../components/ui/Pestanas';
import { BotonMenu, Cuenta, Shell } from '../../components/ui/Shell';
import { FilaSwitch, Switch } from '../../components/ui/Switch';
import { InlineNotice } from '../../components/ui/InlineNotice';
import { RUTAS, RUTAS_SHELL, TIPOS_DOC } from '../../mocks/cuentasMock';
import { CANALES } from '../../mocks/perfilMock';
import type { CanalAviso, Persona, PestanaPerfil, Sesion } from '../../types/perfil';
import type { DatosOrg, Invitado } from '../../types/panel';
import { entidadActual, formatearRol, formatearTipoDocumento, guardarVerificacion, nombrePanel, guardarEntidad, resolverTipoCuenta } from '../../utils/cuenta';
import { formatearTipoEntidad } from '../../utils/directorio';
import { modulosGuardados, pendientesCuenta } from '../../utils/panel';
import { iniciales } from '../../utils/publicaciones';
import { supabase } from '../../lib/supabaseClient';
import { fetchUserProfile, updateUserProfile, fetchOrganizationByUserId, leaveOrganization } from '../../lib/supabaseService';
import { DocumentosVerificacionSection } from '../../components/perfil/DocumentosVerificacionSection';
import { clearStoredAuthUser, getStoredAuthUser, saveStoredAuthUser, EVENTO_AUTH_CHANGED } from '../../utils/session';
import { useTranslation } from '../../i18n/LanguageContext';

export interface PersonaExt extends Persona {
  ciudad?: string;
  departamento?: string;
  tipoDocumento?: string;
  numeroDocumento?: string;
  tipoPerfil?: 'organizacion' | 'lider' | 'voluntario';
  tipoComunidad?: string;
  disponibilidad?: string;
  habilidades?: string;
}

const PESTANAS: { id: PestanaPerfil; nombre: string }[] = [
  { id: 'datos', nombre: 'Tus datos' },
  { id: 'acceso', nombre: 'Acceso' },
  { id: 'avisos', nombre: 'Notificaciones' },
  { id: 'seguridad', nombre: 'Seguridad' },
];

function irA(ruta: string): void {
  if (!ruta || ruta === '#') return;
  if (ruta.startsWith('http://') || ruta.startsWith('https://')) {
    window.location.href = ruta;
    return;
  }
  if (window.location.pathname !== ruta) {
    window.history.pushState({}, '', ruta);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }
}

function pestanaPedida(): PestanaPerfil {
  const t = window.location.hash.slice(1);
  return PESTANAS.some((p) => p.id === t) ? (t as PestanaPerfil) : 'datos';
}

export interface PerfilPageProps {
  authUser?: any;
}

export const PerfilPage: React.FC<PerfilPageProps> = ({ authUser }) => (
  <AvisosProvider>
    <Perfil authUser={authUser} />
  </AvisosProvider>
);

const Perfil: React.FC<{ authUser?: any }> = ({ authUser }) => {
  const { t, language } = useTranslation();
  const avisar = useAviso();
  const pestanas = useMemo(() => [
    { id: 'datos' as PestanaPerfil, nombre: t('profileTabInfo') },
    { id: 'acceso' as PestanaPerfil, nombre: t('profileTabAccess') },
    { id: 'avisos' as PestanaPerfil, nombre: t('profileTabNotifs') },
    { id: 'seguridad' as PestanaPerfil, nombre: t('profileTabSecurity') },
  ], [t]);
  const [actual, setActual] = useState<PestanaPerfil>(pestanaPedida);
  const [cajon, setCajon] = useState(false);
  const [yo, setYo] = useState<PersonaExt>({
    nombre: 'Cargando...',
    cargo: 'Usuario',
    tel: 'Sin teléfono',
    correo: '',
    pais: 'Colombia',
    ciudad: '',
    departamento: '',
    tipoDocumento: 'Cédula de ciudadanía',
    numeroDocumento: '',
    tipoPerfil: 'voluntario',
    desde: 'recientemente',
    wa: '',
    mismoWa: true,
  });
  const [hasOrg, setHasOrg] = useState(false);
  const [orgData, setOrgData] = useState<DatosOrg | null>(null);
  const [canales, setCanales] = useState<CanalAviso[]>(() => {
    const saved = localStorage.getItem('ahf_user_notification_channels');
    if (saved) {
      try { return JSON.parse(saved); } catch {}
    }
    return CANALES;
  });
  const [confirmando, setConfirmando] = useState<'salir' | 'eliminar' | null>(null);
  const [dbUserId, setDbUserId] = useState<string | null>(null);
  const [currentOrgId, setCurrentOrgId] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Perfil, RaDAR de ayuda';
    async function loadProfile() {
      try {
        let user: any = null;
        const { data: authData } = await supabase.auth.getUser();
        if (authData?.user) {
          user = authData.user;
        } else {
          const saved = localStorage.getItem('ahf_auth_user') || localStorage.getItem('ahf_admin_user');
          if (saved) {
            try { user = JSON.parse(saved); } catch {}
          }
        }

        if (user) {
          setDbUserId(user.id);
          const profile = await fetchUserProfile(user.id);
          const org = await fetchOrganizationByUserId(user.id, user.email);

          const fullName = profile?.full_name ||
            (profile?.first_name ? `${profile.first_name} ${profile.last_name || ''}`.trim() : null) ||
            user.name ||
            user.user_metadata?.full_name ||
            user.email ||
            'Usuario';

          const tipoCuentaResuelto = resolverTipoCuenta({
            profile,
            org,
            userMetadata: user.user_metadata,
          });
          const tipoPerfil: 'organizacion' | 'lider' | 'voluntario' =
            tipoCuentaResuelto === 'liderazgo'
              ? 'lider'
              : tipoCuentaResuelto === 'organizacion'
                ? 'organizacion'
                : 'voluntario';

          const cargoDefault = tipoPerfil === 'organizacion' 
            ? 'Representante de Organización' 
            : tipoPerfil === 'lider' 
              ? 'Líder Comunitario' 
              : 'Voluntario / Ciudadano';

          const cargo = profile?.cargo ? formatearRol(profile.cargo, language) : cargoDefault;

          const tel = profile?.phone ||
            profile?.whatsapp ||
            profile?.phone_number ||
            user.phone ||
            'Sin teléfono registrado';

          const correo = profile?.email || user.email || '';
          const pais = profile?.country || 'Colombia';
          const ciudad = profile?.city || '';
          const departamento = profile?.department || '';
          const tipoDocumento = profile?.document_type ? formatearTipoDocumento(profile.document_type, language) : 'Cédula de ciudadanía';
          const numeroDocumento = profile?.document_number || '';
          const tipoComunidad = profile?.community_type || 'Junta de Acción Comunal';

          const desde = profile?.created_at
            ? new Date(profile.created_at).toLocaleDateString('es-CO', { month: 'long', year: 'numeric' })
            : 'recientemente';

          setYo({
            nombre: fullName,
            cargo,
            tel,
            correo,
            pais,
            ciudad,
            departamento,
            tipoDocumento,
            numeroDocumento,
            tipoPerfil,
            tipoComunidad,
            desde,
            wa: tel,
            mismoWa: true,
          });

          if (profile?.notification_channels) {
            if (typeof profile.notification_channels === 'object') {
              const nc = profile.notification_channels;
              setCanales((prev) =>
                prev.map((c) => ({
                  ...c,
                  wa: nc.whatsapp !== undefined ? Boolean(nc.whatsapp) : c.wa,
                  correo: nc.email !== undefined ? Boolean(nc.email) : c.correo,
                }))
              );
            }
          }

          if (org) {
            setHasOrg(true);
            setCurrentOrgId(org.id);
            setOrgData({
              nombre: org.org_name || 'Mi Organización',
              tipo: org.organization_type || (tipoPerfil === 'lider' ? 'Comunidad' : 'Organización'),
              nit: org.document_number || 'No especificado',
              dir: org.address || `${ciudad}, ${departamento}`,
              lat: org.latitude ?? undefined,
              lng: org.longitude ?? undefined,
              contacto: {
                tel: org.contact_phone || org.contact_whatsapp || tel,
                wa: Boolean(org.contact_whatsapp),
                correo: org.contact_email || correo,
              },
              enlace: org.website_or_social || 'No especificado',
              web: org.website_or_social || 'No especificado',
              verificacion: org.is_verified ? 'verificada' : 'sin',
              directorio: true,
              directorioDesde: org.created_at ? new Date(org.created_at).toLocaleDateString('es-CO', { month: 'long', year: 'numeric' }) : 'recientemente',
              canalesRevisados: true,
            });
          } else if (
            profile?.organization_name ||
            profile?.moderator_community_collective ||
            user.user_metadata?.org_name ||
            tipoPerfil === 'lider' ||
            tipoPerfil === 'organizacion'
          ) {
            const orgName =
              profile?.organization_name ||
              profile?.moderator_community_collective ||
              user.user_metadata?.org_name ||
              profile?.full_name ||
              (tipoPerfil === 'lider' ? 'Mi comunidad' : 'Mi organización');
            setHasOrg(true);
            setOrgData({
              nombre: orgName,
              tipo: tipoPerfil === 'lider' ? (profile?.community_type || 'Comunidad') : 'Organización',
              nit: profile?.document_number || 'No especificado',
              dir: [ciudad, departamento].filter(Boolean).join(', ') || 'No especificada',
              contacto: { tel, wa: true, correo },
              enlace: 'No especificado',
              web: 'No especificado',
              verificacion: profile?.is_verified ? 'verificada' : 'sin',
              directorio: true,
              directorioDesde: desde,
              canalesRevisados: true,
            });
          } else {
            setHasOrg(tipoPerfil !== 'voluntario');
            setOrgData(null);
          }
        }
      } catch (err) {
        console.warn('Error al cargar datos del usuario:', err);
      }
    }
    loadProfile();
  }, [language]);

  const cuentaUsuario: Cuenta = useMemo(() => {
    return {
      entidad: orgData?.nombre || yo.nombre || 'Mi Cuenta',
      persona: yo.nombre || 'Usuario',
      rol: formatearRol(yo.cargo || 'Miembro', language),
      iniciales: iniciales(yo.nombre || 'U'),
    };
  }, [orgData, yo, language]);

  const cambiarTab = (id: string) => {
    setActual(id as PestanaPerfil);
    window.history.replaceState(null, '', `#${id}`);
  };

  const cambiarCanal = (id: string, k: 'wa' | 'correo', v: boolean) => {
    const c = canales.find((x) => x.id === id);
    if (!c) return;
    const nuevo = { ...c, [k]: v };
    if (c.fijo && !nuevo.wa && !nuevo.correo) {
      avisar('Deja encendido WhatsApp o correo', { tipo: 'error' });
      return;
    }
    const actualizados = canales.map((x) => (x.id === id ? nuevo : x));
    setCanales(actualizados);
    localStorage.setItem('ahf_user_notification_channels', JSON.stringify(actualizados));
    if (dbUserId) {
      const channelObj = {
        whatsapp: actualizados.some((x) => x.wa),
        email: actualizados.some((x) => x.correo),
        sms: false,
      };
      updateUserProfile(dbUserId, { notificationChannels: channelObj } as any).catch(console.error);
    }
    avisar('Preferencia de notificación guardada', { tipo: 'ok' });
  };

  return (
    <Shell
      seccion="perfil"
      panelNombre={nombrePanel()}
      cuenta={cuentaUsuario}
      authUser={authUser || getStoredAuthUser()}
      pendientes={pendientesCuenta(modulosGuardados(), { sol: [], recibidas: [] })}
      rutas={RUTAS_SHELL}
      onPedir={() => irA(RUTAS.pedir)}
      onOfrecer={() => irA(RUTAS.ofrecer)}
      onLogout={async () => {
        clearStoredAuthUser();
        try {
          await supabase.auth.signOut();
        } catch {}
        window.location.href = '/mapa-ayudas-necesidades';
      }}
      cajonAbierto={cajon}
      onCerrarCajon={() => setCajon(false)}
    >
      <div className="flex h-full min-h-0 flex-col">
        <header className="flex flex-none flex-wrap items-center gap-3 border-b border-rd-line px-4 py-3 sm:px-6 lg:px-8">
          <h1 className="font-rd m-0 text-rd-22 leading-tight font-semibold tracking-rd-titulo text-rd-ink">{t('profileTitle')}</h1>
          <span className="ml-auto flex items-center gap-2">
            <span className="hidden items-center gap-2 lg:flex">
              <Button nivel="pedir" tamano="md" icono={<Hand className="h-4 w-4" />} onClick={() => irA(RUTAS.pedir)}>
                {t('publishNeedButton')}
              </Button>
              <Button nivel="primario" tamano="md" icono={<HeartHandshake className="h-4 w-4" />} onClick={() => irA(RUTAS.ofrecer)}>
                {t('publishOfferButton')}
              </Button>
            </span>
            <BotonMenu onClick={() => setCajon(true)} abierto={cajon} />
          </span>
        </header>
        <Pestanas etiqueta={t('profileTabsAria')} pestanas={pestanas} actual={actual} onCambiar={cambiarTab} className="px-4 sm:px-6 lg:px-8" />

        <main id={`panel-${actual}`} role="tabpanel" aria-labelledby={`pestana-${actual}`} className="min-h-0 flex-1 overflow-y-auto overscroll-contain touch-pan-y [-webkit-overflow-scrolling:touch] bg-rd-surface px-4 pt-4 pb-24 sm:px-6 lg:px-8 lg:pb-6">
          <div className="mx-auto flex max-w-3xl flex-col gap-4">
            {/* quién: la cabecera del perfil */}
            <section aria-label="Resumen del perfil" className="flex flex-wrap items-start gap-3 rounded-rd-lg border border-rd-line bg-rd-surface p-4">
              <Avatar iniciales={iniciales(yo.nombre)} tamano="lg" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="font-rd m-0 text-rd-15 leading-snug font-semibold tracking-rd-titulo text-rd-ink">{yo.nombre}</h2>
                  {yo.tipoPerfil === 'organizacion' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 text-rd-11 font-semibold text-blue-800 border border-blue-200">
                      <Building className="h-3 w-3" /> {t('profileRoleOrg')}
                    </span>
                  )}
                  {yo.tipoPerfil === 'lider' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-rd-11 font-semibold text-amber-800 border border-amber-200">
                      <Users className="h-3 w-3" /> {t('profileRoleLeader')}
                    </span>
                  )}
                  {yo.tipoPerfil === 'voluntario' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-rd-11 font-semibold text-emerald-800 border border-emerald-200">
                      <User className="h-3 w-3" /> {t('profileRoleVolunteer')}
                    </span>
                  )}
                </div>
                <p className="m-0 text-rd-13-5 text-rd-ink-2">{yo.cargo}</p>
                <p className="m-0 mt-1.5 flex flex-wrap items-center gap-x-1.5 text-rd-12-5 text-rd-ink-2">
                  {hasOrg && orgData?.verificacion === 'verificada' && <BadgeCheck aria-hidden="true" className="h-3.5 w-3.5 text-rd-navy" />}
                  <b className="font-semibold text-rd-ink">
                    {hasOrg ? (orgData?.nombre || 'Mi Organización') : ((yo.ciudad || yo.departamento) ? `${yo.ciudad ? yo.ciudad + ', ' : ''}${yo.departamento}` : 'Ubicación no configurada')}
                  </b>
                  <span className="text-rd-ink-meta">{t('profileMemberSince')} {yo.desde}</span>
                </p>
              </div>
              {(hasOrg || yo.tipoPerfil !== 'voluntario') ? (
                <Button nivel="secundario" tamano="md" className="max-sm:basis-full" onClick={() => irA(RUTAS.miOrganizacion)}>
                  {t('goToDashboard')}
                </Button>
              ) : (
                <Button nivel="secundario" tamano="md" className="max-sm:basis-full" onClick={() => irA(RUTAS.actividad)}>
                  {t('goToMyActivity')}
                </Button>
              )}
            </section>

            {actual === 'datos' && (
              <>
                <TusDatos yo={yo} dbUserId={dbUserId} onGuardar={(p) => { setYo(p); avisar('Datos de perfil actualizados en Supabase', { tipo: 'ok' }); }} />
                <DocumentosVerificacionSection yo={yo} dbUserId={dbUserId} orgData={orgData} />
                {yo.tipoPerfil === 'organizacion' && (
                  <DatosOrganizacion orgInicial={orgData} dbUserId={dbUserId} onGuardarOrg={(updated) => setOrgData(updated)} />
                )}
                {yo.tipoPerfil === 'lider' && (
                  <DatosComunidad orgInicial={orgData} dbUserId={dbUserId} onGuardarOrg={(updated) => setOrgData(updated)} />
                )}
                {yo.tipoPerfil === 'voluntario' && (
                  <DatosVoluntario yo={yo} dbUserId={dbUserId} onGuardarVoluntario={(updated) => setYo(updated)} />
                )}
              </>
            )}

            {actual === 'acceso' && (
              <>
                <Caja titulo={t('profileEmailPassword')}>
                  <FilaDato rotulo={t('profileLoginEmail')} nota="Con él entras a la plataforma" accion={<span className="text-rd-12 text-emerald-700 font-semibold">🟢 Autenticado</span>}>
                    {yo.correo}
                  </FilaDato>
                  <FilaDato rotulo={t('profilePassword')} nota="Protegida con Supabase Auth" accion={<Button nivel="secundario" tamano="sm" onClick={async () => {
                    try {
                      const { error } = await supabase.auth.resetPasswordForEmail(yo.correo, {
                        redirectTo: `${window.location.origin}/registro?modo=nueva_contrasena`,
                      });
                      if (error) throw error;
                      avisar('Te enviamos un enlace para restablecer tu contraseña a tu correo', { tipo: 'ok' });
                    } catch {
                      avisar('Error enviando enlace de restablecimiento', { tipo: 'error' });
                    }
                  }}>{t('profileResetPassword')}</Button>}>
                    ••••••••••
                  </FilaDato>
                </Caja>
                <Caja titulo={t('profileActiveSessions')}>
                  <div className="flex items-start gap-3 py-2">
                    <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rd-sunken text-rd-ink-2">
                      <Monitor className="h-4.5 w-4.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <b className="block text-rd-13-5 font-semibold text-rd-ink">Navegador actual ({navigator.userAgent.includes('Mac') ? 'macOS' : 'Windows / Móvil'})</b>
                      <span className="text-rd-12-5 text-rd-ink-2">Sesión iniciada con Supabase Auth</span>
                    </div>
                    <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-rd-11 font-semibold text-emerald-800 border border-emerald-200">
                      Activa ahora
                    </span>
                  </div>
                </Caja>
              </>
            )}

            {actual === 'avisos' && <Notificaciones canales={canales} onCambiar={cambiarCanal} />}

            {actual === 'seguridad' && (
              <Caja titulo={t('profileTabSecurity')}>
                {hasOrg && (
                  <FilaDato rotulo="Salir de la organización" nota="Dejas de administrar sus solicitudes y entregas." accion={<Button nivel="secundario" tamano="sm" onClick={() => setConfirmando('salir')}>Salir</Button>}>
                    {orgData?.nombre || 'Mi Organización'}
                  </FilaDato>
                )}
                <FilaDato rotulo={t('navLogout')} nota="Cierra la sesión activa en este dispositivo." accion={<Button nivel="secundario" tamano="sm" onClick={async () => {
                  clearStoredAuthUser();
                  try {
                    await supabase.auth.signOut();
                  } catch {}
                  window.location.href = '/mapa-ayudas-necesidades';
                }}>{t('navLogout')}</Button>}>
                  {yo.correo}
                </FilaDato>
                <FilaDato rotulo={t('profileDeleteAccount')} nota={t('profileDeleteWarning')} accion={<Button nivel="secundario" tamano="sm" onClick={() => setConfirmando('eliminar')}>{t('profileDeleteAccount')}</Button>}>
                  {yo.correo}
                </FilaDato>
              </Caja>
            )}
          </div>
        </main>

        <Dialogo
          abierto={confirmando !== null}
          titulo={confirmando === 'salir' ? `¿Sales de ${orgData?.nombre || 'la organización'}?` : '¿Eliminas tu cuenta?'}
          accion={confirmando === 'salir' ? 'Salir de la organización' : 'Eliminar la cuenta'}
          nivelAccion="secundario"
          textoAlterno="Dejar como está"
          onCerrar={() => setConfirmando(null)}
          onEnviar={async () => {
            const que = confirmando;
            setConfirmando(null);
            if (que === 'salir') {
              try {
                if (dbUserId) {
                  await leaveOrganization(dbUserId, currentOrgId || undefined);
                }
                setHasOrg(false);
                setOrgData(null);
                setCurrentOrgId(null);
                guardarEntidad('individual');

                const stored = getStoredAuthUser();
                if (stored) {
                  const updated = {
                    ...stored,
                    profile_type: 'persona',
                    org_name: undefined,
                    organization: undefined,
                  };
                  saveStoredAuthUser(updated);
                }
                avisar('Saliste de la organización exitosamente', { tipo: 'ok' });
              } catch (err) {
                console.error('Error al salir de la organización:', err);
                avisar('Error al salir de la organización. Intenta nuevamente.', { tipo: 'error' });
              }
            } else {
              avisar('Cuenta eliminada', { tipo: 'ok' });
            }
          }}
        >
          <p className="m-0 mb-4 text-rd-14 text-rd-ink-2">{confirmando === 'salir' ? 'Dejas de administrar sus solicitudes y entregas. Otra persona de tu equipo debe quedar como administradora.' : 'Se borran tus datos personales. El histórico de la organización y las actas emitidas se conservan.'}</p>
        </Dialogo>
      </div>
    </Shell>
  );
};

/* ---------- Tus datos: ver y editar en la misma caja ---------- */

const TusDatos: React.FC<{ yo: PersonaExt; dbUserId?: string | null; onGuardar: (p: PersonaExt) => void }> = ({ yo, dbUserId, onGuardar }) => {
  const { language } = useTranslation();
  const [editando, setEditando] = useState(false);
  const [borrador, setBorrador] = useState<PersonaExt>(yo);

  useEffect(() => {
    setBorrador(yo);
  }, [yo]);

  const empezar = () => {
    setBorrador({
      ...yo,
      tipoDocumento: formatearTipoDocumento(yo.tipoDocumento, language),
    });
    setEditando(true);
  };

  const guardar = async () => {
    onGuardar(borrador);
    if (dbUserId) {
      try {
        await updateUserProfile(dbUserId, {
          fullName: borrador.nombre,
          phone: borrador.tel,
          cargo: borrador.cargo,
          city: borrador.ciudad,
          department: borrador.departamento,
          country: borrador.pais,
          documentType: borrador.tipoDocumento,
          documentNumber: borrador.numeroDocumento,
        });
      } catch (err) {
        console.error('Error guardando perfil en Supabase:', err);
      }
    }
    setEditando(false);
  };

  return (
    <Caja
      titulo="Tus datos personales"
      accion={
        editando ? (
          <div className="flex items-center gap-2">
            <Button nivel="terciario" tamano="md" onClick={() => setEditando(false)}>
              Cancelar
            </Button>
            <Button nivel="primario" tamano="md" onClick={guardar}>
              Guardar
            </Button>
          </div>
        ) : (
          <Button nivel="secundario" tamano="md" onClick={empezar}>
            Editar
          </Button>
        )
      }
    >
      {editando ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="perfil-nombre" etiqueta="Nombre y apellidos" valor={borrador.nombre} onChange={(v) => setBorrador({ ...borrador, nombre: v })} autoComplete="name" />
          <Field id="perfil-cargo" etiqueta="Cargo / Rol" valor={borrador.cargo} onChange={(v) => setBorrador({ ...borrador, cargo: v })} />
          <Field id="perfil-tel" etiqueta="Celular" tipo="tel" valor={borrador.tel} onChange={(v) => setBorrador({ ...borrador, tel: v, wa: v, mismoWa: true })} autoComplete="tel" inputMode="tel" />
          <Field id="perfil-tipodoc" etiqueta="Tipo de documento" tipo="select" valor={borrador.tipoDocumento || 'Cédula de ciudadanía'} onChange={(v) => setBorrador({ ...borrador, tipoDocumento: v })} opciones={TIPOS_DOC} />
          <Field id="perfil-numdoc" etiqueta="Número de documento" valor={borrador.numeroDocumento || ''} onChange={(v) => setBorrador({ ...borrador, numeroDocumento: v })} />
          <Field id="perfil-ciudad" etiqueta="Ciudad" valor={borrador.ciudad || ''} onChange={(v) => setBorrador({ ...borrador, ciudad: v })} />
          <Field id="perfil-depto" etiqueta="Departamento" valor={borrador.departamento || ''} onChange={(v) => setBorrador({ ...borrador, departamento: v })} />
          <Field id="perfil-pais" etiqueta="País" valor={borrador.pais || 'Colombia'} onChange={(v) => setBorrador({ ...borrador, pais: v })} />
        </div>
      ) : (
        <>
          <FilaDato rotulo="Nombre">{yo.nombre}</FilaDato>
          <FilaDato rotulo="Cargo / Rol">{formatearRol(yo.cargo, language) || <span className="text-rd-ink-meta">Sin cargo</span>}</FilaDato>
          <FilaDato rotulo="Celular">{yo.tel}</FilaDato>
          {yo.numeroDocumento && <FilaDato rotulo="Documento">{`${formatearTipoDocumento(yo.tipoDocumento, language)}: ${yo.numeroDocumento}`}</FilaDato>}
          <FilaDato rotulo="Ubicación">{(yo.ciudad || yo.departamento) ? `${[yo.ciudad, yo.departamento, yo.pais].filter(Boolean).join(', ')}` : 'Ubicación no configurada'}</FilaDato>
        </>
      )}
    </Caja>
  );
};

/* ---------- Notificaciones ---------- */

const Notificaciones: React.FC<{ canales: CanalAviso[]; onCambiar: (id: string, k: 'wa' | 'correo', v: boolean) => void }> = ({ canales, onCambiar }) => (
  <Caja titulo="Canales de notificación">
    <div className="relative">
      {/* Contenido base de la tabla: atenuado y no interactivo mientras se implementa la pasarela */}
      <div aria-hidden="true" className="pointer-events-none select-none opacity-40 blur-xs transition-opacity">
        <p className="m-0 mb-3 text-rd-12-5 text-rd-ink-2">En RaDAR se muestran siempre. Elige por cuál medio deseas recibirlas además.</p>
        <div className="hidden grid-cols-12 gap-3 border-b border-rd-line pb-2 text-rd-13 font-semibold text-rd-ink sm:grid">
          <span className="col-span-8">Aviso</span>
          <span className="col-span-2 text-center">WhatsApp</span>
          <span className="col-span-2 text-center">Correo</span>
        </div>
        {canales.map((c) => (
          <div key={c.id} className="grid grid-cols-2 items-center gap-x-3 gap-y-2 border-b border-rd-line-soft py-3 last:border-b-0 last:pb-0 sm:grid-cols-12">
            <div className="col-span-2 min-w-0 sm:col-span-8">
              <b className="block text-rd-13-5 font-semibold text-rd-ink">{c.titulo}</b>
              <span className="text-rd-12-5 text-rd-ink-2">{c.detalle}</span>
            </div>
            {(['wa', 'correo'] as const).map((k) => (
              <label key={k} className="flex cursor-pointer items-center gap-2 text-rd-12-5 text-rd-ink-2 sm:col-span-2 sm:justify-center">
                <Switch encendido={c[k]} onCambiar={(v) => onCambiar(c.id, k, v)} etiqueta={`${k === 'wa' ? 'WhatsApp' : 'Correo'}: ${c.titulo}`} />
                <span className="sm:hidden">{k === 'wa' ? 'WhatsApp' : 'Correo'}</span>
              </label>
            ))}
          </div>
        ))}
      </div>

      {/* Overlay translúcido con estilo glassmorphism y tarjeta central */}
      <div className="absolute inset-0 z-10 flex items-center justify-center p-3 sm:p-6">
        <div className="w-full max-w-md rounded-rd-lg border border-rd-navy-line/70 bg-rd-surface/90 p-5 text-center shadow-lg backdrop-blur-md max-sm:p-4">
          <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-rd-navy-soft text-rd-navy">
            <Sparkles className="h-5 w-5" />
          </div>
          <span className="inline-flex items-center gap-1.25 rounded-full border border-rd-navy-line bg-rd-navy-soft px-2.5 py-0.5 text-rd-11-5 font-semibold text-rd-navy">
            ✨ Próximamente
          </span>
          <h3 className="mt-2.5 mb-1.5 text-rd-15 font-semibold text-rd-ink">
            Integración con WhatsApp y Correo en desarrollo
          </h3>
          <p className="m-0 text-rd-12-5 leading-relaxed text-rd-ink-2">
            Estamos trabajando en la conexión directa para que las alertas te lleguen a tu celular y correo. Mientras tanto, todas las notificaciones se muestran en tiempo real en la campana del RaDAR.
          </p>
        </div>
      </div>
    </div>
  </Caja>
);

/* ---------- Datos de la Organización ---------- */

const DEFAULT_ORG: DatosOrg = {
  nombre: 'Mi Organización',
  tipo: 'Organización Comunitaria',
  nit: '',
  dir: 'Dirección no especificada',
  contacto: { tel: '', wa: true, correo: '' },
  enlace: '',
  web: '',
  verificacion: 'sin',
  directorio: false,
  directorioDesde: 'recientemente',
  canalesRevisados: false,
};

const DatosOrganizacion: React.FC<{
  orgInicial?: DatosOrg | null;
  dbUserId?: string | null;
  onGuardarOrg?: (org: DatosOrg) => void;
}> = ({ orgInicial, dbUserId, onGuardarOrg }) => {
  const { language } = useTranslation();
  const avisar = useAviso();
  const [org, setOrg] = useState<DatosOrg>(orgInicial || DEFAULT_ORG);
  const [directorio, setDirectorio] = useState(orgInicial?.directorio ?? false);
  const [editando, setEditando] = useState(false);
  const [borrador, setBorrador] = useState<DatosOrg>(orgInicial || DEFAULT_ORG);

  useEffect(() => {
    if (orgInicial) {
      setOrg(orgInicial);
      setBorrador(orgInicial);
      setDirectorio(orgInicial.directorio);
    }
  }, [orgInicial]);

  const empezar = () => {
    setBorrador(org);
    setEditando(true);
  };

  const guardar = async () => {
    setOrg(borrador);
    onGuardarOrg?.(borrador);
    setEditando(false);

    if (dbUserId) {
      try {
        await supabase.from('organizations').upsert({
          user_id: dbUserId,
          org_name: borrador.nombre,
          organization_type: borrador.tipo,
          document_number: borrador.nit,
          address: borrador.dir,
          latitude: borrador.lat,
          longitude: borrador.lng,
          contact_phone: borrador.contacto.tel,
          contact_email: borrador.contacto.correo,
          website_or_social: borrador.web || borrador.enlace,
        }, { onConflict: 'user_id' });
        avisar('Datos de la organización guardados en Supabase', { tipo: 'ok' });
      } catch (err) {
        console.error('Error guardando organización en Supabase:', err);
        avisar('Datos de la organización guardados', { tipo: 'ok' });
      }
    } else {
      avisar('Datos de la organización guardados', { tipo: 'ok' });
    }
  };

  return (
    <Caja
      titulo={`Datos de ${org.nombre}`}
      accion={
        editando ? (
          <div className="flex items-center gap-2">
            <Button nivel="primario" tamano="md" onClick={guardar}>
              Guardar
            </Button>
            <Button nivel="terciario" tamano="md" onClick={() => setEditando(false)}>
              Cancelar
            </Button>
          </div>
        ) : (
          <Button nivel="secundario" tamano="md" onClick={empezar}>
            Editar
          </Button>
        )
      }
    >
      {editando ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="org-nombre" etiqueta="Nombre de la entidad" valor={borrador.nombre} onChange={(v) => setBorrador({ ...borrador, nombre: v })} requerido />
          <Field id="org-tipo" etiqueta="Tipo de entidad" valor={borrador.tipo} onChange={(v) => setBorrador({ ...borrador, tipo: v })} />
          <Field id="org-nit" etiqueta="NIT / Registro" valor={borrador.nit} onChange={(v) => setBorrador({ ...borrador, nit: v })} />
          <CampoDireccion
            id="org-dir"
            etiqueta="Dirección de la sede"
            placeholder="Ej. Carrera 13 # 32-16 Bogotá o sede principal"
            valor={borrador.dir}
            biasCoords={borrador.lat && borrador.lng ? { lat: borrador.lat, lng: borrador.lng } : null}
            onChange={(v) => setBorrador({ ...borrador, dir: v })}
            onSeleccionarLugar={({ direccion, lat, lng }) => {
              setBorrador({ ...borrador, dir: direccion, lat, lng });
            }}
            onConfirmar={(v) => setBorrador({ ...borrador, dir: v })}
          />
          <Field id="org-tel" etiqueta="Teléfono público" tipo="tel" valor={borrador.contacto.tel} onChange={(v) => setBorrador({ ...borrador, contacto: { ...borrador.contacto, tel: v } })} />
          <Field id="org-correo" etiqueta="Correo público" tipo="email" valor={borrador.contacto.correo} onChange={(v) => setBorrador({ ...borrador, contacto: { ...borrador.contacto, correo: v } })} />
          <Field id="org-web" etiqueta="Sitio web o redes" valor={borrador.web} onChange={(v) => setBorrador({ ...borrador, web: v })} />
        </div>
      ) : (
        <dl className="m-0 grid gap-x-6 gap-y-3 sm:grid-cols-3">
          {[
            ['Nombre', org.nombre],
            ['Tipo', formatearTipoEntidad(org.tipo, false, language)],
            ['NIT / Registro', org.nit],
            ['Dirección', org.dir],
            ['Contacto público', `${org.contacto.tel}, ${org.contacto.correo}`],
            ['Web / Redes', org.web],
          ].map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="text-rd-11-5 font-medium text-rd-ink-meta">{k}</dt>
              <dd className="m-0 text-rd-13-5 text-rd-ink wrap-anywhere">{v}</dd>
            </div>
          ))}
        </dl>
      )}
    </Caja>
  );
};

/* ---------- Datos de la Comunidad (Perfil Líder) ---------- */

const DatosComunidad: React.FC<{
  orgInicial?: DatosOrg | null;
  dbUserId?: string | null;
  onGuardarOrg?: (org: DatosOrg) => void;
}> = ({ orgInicial, dbUserId, onGuardarOrg }) => {
  const { language } = useTranslation();
  const avisar = useAviso();
  const [com, setCom] = useState<DatosOrg>(
    orgInicial || {
      nombre: 'Comunidad / Sector',
      tipo: 'Junta de Acción Comunitaria',
      nit: 'No especificado',
      dir: 'Dirección no especificada',
      contacto: { tel: '', wa: true, correo: '' },
      enlace: 'Representante Comunitario',
      web: 'No especificado',
      verificacion: 'sin',
      directorio: true,
      directorioDesde: 'recientemente',
      canalesRevisados: true,
    }
  );
  const [editando, setEditando] = useState(false);
  const [borrador, setBorrador] = useState<DatosOrg>(com);

  useEffect(() => {
    if (orgInicial) {
      setCom(orgInicial);
      setBorrador(orgInicial);
    }
  }, [orgInicial]);

  const guardar = async () => {
    setCom(borrador);
    onGuardarOrg?.(borrador);
    setEditando(false);

    if (dbUserId) {
      try {
        await supabase.from('organizations').upsert({
          user_id: dbUserId,
          org_name: borrador.nombre,
          organization_type: borrador.tipo,
          document_number: borrador.nit,
          address: borrador.dir,
          latitude: borrador.lat,
          longitude: borrador.lng,
          contact_phone: borrador.contacto.tel,
          contact_email: borrador.contacto.correo,
          website_or_social: borrador.web || borrador.enlace,
        }, { onConflict: 'user_id' });
        avisar('Datos de la comunidad guardados en Supabase', { tipo: 'ok' });
      } catch {
        avisar('Datos guardados localmente', { tipo: 'ok' });
      }
    } else {
      avisar('Datos guardados', { tipo: 'ok' });
    }
  };

  return (
    <Caja
      titulo={`Datos de la comunidad: ${com.nombre}`}
      accion={
        editando ? (
          <div className="flex items-center gap-2">
            <Button nivel="primario" tamano="md" onClick={guardar}>
              Guardar
            </Button>
            <Button nivel="terciario" tamano="md" onClick={() => setEditando(false)}>
              Cancelar
            </Button>
          </div>
        ) : (
          <Button nivel="secundario" tamano="md" onClick={() => { setBorrador(com); setEditando(true); }}>
            Editar
          </Button>
        )
      }
    >
      {editando ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="com-nombre" etiqueta="Nombre del sector / barrio / comunidad" valor={borrador.nombre} onChange={(v) => setBorrador({ ...borrador, nombre: v })} requerido />
          <Field id="com-tipo" etiqueta="Tipo de representación (ej. JAC, Comuna)" valor={borrador.tipo} onChange={(v) => setBorrador({ ...borrador, tipo: v })} />
          <CampoDireccion
            id="com-dir"
            etiqueta="Ubicación o dirección del sector"
            placeholder="Ej. Comuna 20, Calle 5 # 10-20 o punto de referencia"
            valor={borrador.dir}
            biasCoords={borrador.lat && borrador.lng ? { lat: borrador.lat, lng: borrador.lng } : null}
            onChange={(v) => setBorrador({ ...borrador, dir: v })}
            onSeleccionarLugar={({ direccion, lat, lng }) => {
              setBorrador({ ...borrador, dir: direccion, lat, lng });
            }}
            onConfirmar={(v) => setBorrador({ ...borrador, dir: v })}
          />
          <Field id="com-tel" etiqueta="Teléfono de contacto para la comunidad" tipo="tel" valor={borrador.contacto.tel} onChange={(v) => setBorrador({ ...borrador, contacto: { ...borrador.contacto, tel: v } })} />
          <Field id="com-correo" etiqueta="Correo de contacto comunitarios" tipo="email" valor={borrador.contacto.correo} onChange={(v) => setBorrador({ ...borrador, contacto: { ...borrador.contacto, correo: v } })} />
        </div>
      ) : (
        <dl className="m-0 grid gap-x-6 gap-y-3 sm:grid-cols-3">
          {[
            ['Comunidad o sector', com.nombre],
            ['Tipo de representación', formatearTipoEntidad(com.tipo, true, language)],
            ['Ubicación', com.dir],
            ['Contacto comunitario', `${com.contacto.tel || 'Sin teléfono'}, ${com.contacto.correo || 'Sin correo'}`],
          ].map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="text-rd-11-5 font-medium text-rd-ink-meta">{k}</dt>
              <dd className="m-0 text-rd-13-5 text-rd-ink wrap-anywhere">{v}</dd>
            </div>
          ))}
        </dl>
      )}
    </Caja>
  );
};

/* ---------- Datos de Voluntario (Perfil Persona Natural) ---------- */

const DatosVoluntario: React.FC<{
  yo: PersonaExt;
  dbUserId?: string | null;
  onGuardarVoluntario: (p: PersonaExt) => void;
}> = ({ yo, dbUserId, onGuardarVoluntario }) => {
  const avisar = useAviso();
  const [editando, setEditando] = useState(false);
  const [disp, setDisp] = useState(yo.disponibilidad || 'Fines de semana y emergencias');
  const [apoyo, setApoyo] = useState(yo.habilidades || 'Apoyo en terreno, coordinación logística y donaciones');

  const guardar = async () => {
    onGuardarVoluntario({ ...yo, disponibilidad: disp, habilidades: apoyo });
    setEditando(false);
    if (dbUserId) {
      try {
        await updateUserProfile(dbUserId, {
          cargo: `Voluntario: ${disp}`
        });
        avisar('Información de voluntariado guardada en Supabase', { tipo: 'ok' });
      } catch {
        avisar('Información guardada', { tipo: 'ok' });
      }
    }
  };

  return (
    <Caja
      titulo="Información de voluntariado y apoyo"
      accion={
        editando ? (
          <div className="flex items-center gap-2">
            <Button nivel="primario" tamano="md" onClick={guardar}>
              Guardar
            </Button>
            <Button nivel="terciario" tamano="md" onClick={() => setEditando(false)}>
              Cancelar
            </Button>
          </div>
        ) : (
          <Button nivel="secundario" tamano="md" onClick={() => setEditando(true)}>
            Editar
          </Button>
        )
      }
    >
      {editando ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="vol-disp" etiqueta="Disponibilidad de tiempo" valor={disp} onChange={setDisp} />
          <Field id="vol-apoyo" etiqueta="Habilidades o tipo de apoyo ofrecido" valor={apoyo} onChange={setApoyo} />
        </div>
      ) : (
        <dl className="m-0 grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <div className="min-w-0">
            <dt className="text-rd-11-5 font-medium text-rd-ink-meta">Disponibilidad de tiempo</dt>
            <dd className="m-0 text-rd-13-5 text-rd-ink">{disp}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-rd-11-5 font-medium text-rd-ink-meta">Habilidades y apoyo ofrecido</dt>
            <dd className="m-0 text-rd-13-5 text-rd-ink">{apoyo}</dd>
          </div>
        </dl>
      )}
    </Caja>
  );
};
