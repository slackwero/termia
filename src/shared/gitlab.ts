// La vista GitLab: global, no depende del repo de la consola.
export interface GitlabMr {
  title: string
  reference: string // 'grupo/proyecto!15'
  url: string | null // solo https de gitlab.com
  updatedAt: string | null // ISO
  draft: boolean
  conflicts: boolean
}

export type GitlabOverview =
  | { status: 'disconnected'; canConnect: boolean; configError: string | null } // canConnect: config.json tiene gitlab.aplicacion; configError: lo que está mal en su sección gitlab
  | { status: 'rejected'; canConnect: boolean; configError: string | null } // la conexión guardada ya no sirve (vencida o revocada)
  | { status: 'ok'; user: string; via: 'oauth' | 'pat'; canConnect: boolean; mrs: GitlabMr[] }
  | { status: 'error'; user: string | null; via: 'oauth' | 'pat' | null; canConnect: boolean; message: string }

export type GitlabConnectResult = { ok: true; overview: GitlabOverview } | { ok: false; message: string }
