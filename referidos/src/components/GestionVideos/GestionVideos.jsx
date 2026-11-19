import { useEffect, useRef, useState } from 'react'
import { api } from '../../services/api'
import {
  getYouTubeId,
  ordenarVideos,
  moverVideoEnCatalogo,
} from '../../utils/youtube'
import './GestionVideos.css'

const formularioVacio = { titulo: '', url_youtube: '' }

export default function GestionVideos({ active }) {
  const [videos, setVideos] = useState([])
  const [form, setForm] = useState(formularioVacio)
  const [editandoId, setEditandoId] = useState(null)
  const [cargando, setCargando] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  const [mensaje, setMensaje] = useState('')
  const [reintento, setReintento] = useState(0)
  const [requiereActualizar, setRequiereActualizar] = useState(false)
  const cargaConfirmadaRef = useRef(null)
  const operacionRef = useRef(false)
  const tituloRef = useRef(null)
  const ocupado = cargando || guardando
  const bloqueado = ocupado || requiereActualizar
  const previewId = getYouTubeId(form.url_youtube)

  useEffect(() => {
    if (!active) {
      setCargando(false)
      return
    }
    if (cargaConfirmadaRef.current === reintento) return
    const controller = new AbortController()
    setCargando(true)
    setError('')
    api
      .getVideos({ signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return
        setVideos(ordenarVideos(data))
        setRequiereActualizar(false)
        cargaConfirmadaRef.current = reintento
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message)
      })
      .finally(() => {
        if (!controller.signal.aborted) setCargando(false)
      })
    return () => controller.abort()
  }, [active, reintento])

  const limpiarFormulario = () => {
    setEditandoId(null)
    setForm(formularioVacio)
  }

  const guardar = async (event) => {
    event.preventDefault()
    if (operacionRef.current || cargando || requiereActualizar) return
    if (!form.titulo.trim() || !previewId) {
      setError('Completa el título y una URL de YouTube válida.')
      return
    }
    const anterior = videos.find((video) => video.id === editandoId)
    if (editandoId !== null && !anterior) {
      setError(
        'Este video ya no está en el catálogo. Actualiza los datos antes de continuar.',
      )
      limpiarFormulario()
      return
    }
    const orden = anterior
      ? Number(anterior.orden)
      : videos.reduce(
          (mayor, video) => Math.max(mayor, Number(video.orden)),
          -1,
        ) + 1
    if (!Number.isInteger(orden) || orden < 0 || orden > 2147483647) {
      setError(
        'Reordena el catálogo con las flechas antes de agregar otro video.',
      )
      return
    }
    const datos = {
      titulo: form.titulo.trim(),
      url_youtube: `https://www.youtube.com/watch?v=${previewId}`,
      orden,
    }
    const id = editandoId ?? `temporal-${crypto.randomUUID()}`
    const borrador = { ...form }
    operacionRef.current = true
    setGuardando(true)
    setError('')
    setMensaje('Guardando video...')
    setVideos((prev) =>
      ordenarVideos(
        anterior
          ? prev.map((video) =>
              video.id === id ? { ...video, ...datos, pendiente: true } : video,
            )
          : [...prev, { id, ...datos, pendiente: true }],
      ),
    )
    limpiarFormulario()
    try {
      const guardado = anterior
        ? await api.editarVideo(id, datos)
        : await api.crearVideo(datos)
      setVideos((prev) =>
        ordenarVideos(
          prev.map((video) => (video.id === id ? guardado : video)),
        ),
      )
      setMensaje('Video guardado. Ya está disponible para los referidos.')
    } catch (err) {
      setVideos((prev) =>
        ordenarVideos(
          anterior
            ? prev.map((video) => (video.id === id ? anterior : video))
            : prev.filter((video) => video.id !== id),
        ),
      )
      setForm(borrador)
      setEditandoId(anterior?.id ?? null)
      setMensaje('')
      setError(err.message)
    } finally {
      operacionRef.current = false
      setGuardando(false)
    }
  }

  const editar = (video) => {
    setEditandoId(video.id)
    setForm({
      titulo: video.titulo,
      url_youtube: video.url_youtube,
    })
    setError('')
    setMensaje('')
    tituloRef.current?.focus()
  }

  const eliminar = async (video) => {
    if (
      operacionRef.current ||
      cargando ||
      requiereActualizar ||
      !window.confirm(`¿Eliminar el video "${video.titulo}"?`)
    )
      return
    operacionRef.current = true
    setGuardando(true)
    setError('')
    setMensaje('Eliminando video...')
    setVideos((prev) => prev.filter((item) => item.id !== video.id))
    try {
      await api.eliminarVideo(video.id)
      if (editandoId === video.id) limpiarFormulario()
      setMensaje('Video eliminado.')
    } catch (err) {
      setVideos((prev) => ordenarVideos([...prev, video]))
      setMensaje('')
      setError(err.message)
    } finally {
      operacionRef.current = false
      setGuardando(false)
    }
  }

  const moverVideo = async (video, direccion) => {
    if (operacionRef.current || cargando || requiereActualizar) return
    const anteriores = ordenarVideos(videos)
    const siguientes = moverVideoEnCatalogo(anteriores, video.id, direccion)
    if (!siguientes) return
    const cambios = siguientes.filter(
      (item) =>
        Number(anteriores.find((anterior) => anterior.id === item.id).orden) !==
        item.orden,
    )
    const intentados = []
    operacionRef.current = true
    setGuardando(true)
    setError('')
    setMensaje('Guardando el orden de reproducción...')
    setVideos(
      siguientes.map((item) => ({
        ...item,
        pendiente: cambios.some((cambio) => cambio.id === item.id),
      })),
    )
    try {
      for (const item of cambios) {
        // Incluir la petición fallida: un timeout puede ocurrir después de escribir.
        intentados.push(anteriores.find((anterior) => anterior.id === item.id))
        await api.editarVideo(item.id, {
          titulo: item.titulo,
          url_youtube: item.url_youtube,
          orden: item.orden,
        })
      }
      setVideos(siguientes)
      setMensaje('Orden de reproducción actualizado.')
    } catch (err) {
      const restaurados = await Promise.allSettled(
        intentados.map((item) =>
          api.editarVideo(item.id, {
            titulo: item.titulo,
            url_youtube: item.url_youtube,
            orden: Number(item.orden),
          }),
        ),
      )
      setVideos(anteriores)
      setMensaje('')
      if (restaurados.some((resultado) => resultado.status === 'rejected')) {
        setError(
          'No se pudo confirmar el orden guardado. Vuelve a abrir esta sección o recarga la página antes de continuar.',
        )
        setRequiereActualizar(true)
        // La siguiente entrada a la sección consulta el catálogo completo.
        cargaConfirmadaRef.current = null
      } else {
        setError(
          `No se pudo cambiar el orden. Se restauró la posición anterior. ${err.message}`,
        )
      }
    } finally {
      operacionRef.current = false
      setGuardando(false)
    }
  }

  return (
    <section className="gestion-videos" aria-labelledby="gestion-videos-title">
      <div className="dashboard-page-heading">
        <p className="section-eyebrow">CONTENIDO</p>
        <h1 id="gestion-videos-title">Videos de YouTube</h1>
        <p>
          Gestiona los videos que ven tus referidos y su orden de presentación.
        </p>
      </div>
      {error && (
        <div className="gestion-videos-error" role="alert">
          <p>{error}</p>
          <button
            type="button"
            className="btn-pdf"
            disabled={ocupado}
            onClick={() => setReintento((valor) => valor + 1)}
          >
            Reintentar
          </button>
        </div>
      )}
      <p className="gestion-videos-status" role="status">
        {mensaje || (cargando ? 'Cargando videos...' : '')}
      </p>
      <div className="gestion-videos-layout">
        <section
          className="dashboard-card gestion-video-form-card"
          aria-labelledby="video-form-title"
        >
          <h2 id="video-form-title">
            {editandoId !== null ? 'Editar video' : 'Agregar video'}
          </h2>
          <form onSubmit={guardar}>
            <label htmlFor="video-titulo">Título</label>
            <input
              ref={tituloRef}
              id="video-titulo"
              value={form.titulo}
              maxLength={200}
              required
              disabled={bloqueado}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, titulo: e.target.value }))
              }
            />
            <label htmlFor="video-url">URL de YouTube</label>
            <input
              id="video-url"
              type="text"
              inputMode="url"
              value={form.url_youtube}
              placeholder="https://www.youtube.com/watch?v=..."
              maxLength={2048}
              required
              disabled={bloqueado}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, url_youtube: e.target.value }))
              }
              aria-describedby="video-url-ayuda"
            />
            <small id="video-url-ayuda">
              Acepta enlaces de YouTube, youtu.be y Shorts.
            </small>
            <p className="gestion-video-form-hint">
              Los nuevos videos se agregan al final. Usa las flechas del
              catálogo para cambiar su posición.
            </p>
            {previewId && (
              <img
                className="gestion-video-preview"
                src={`https://i.ytimg.com/vi/${previewId}/hqdefault.jpg`}
                alt="Vista previa del video de YouTube"
              />
            )}
            <div className="gestion-video-form-actions">
              <button
                type="submit"
                className="btn-primary"
                disabled={bloqueado}
              >
                {guardando
                  ? 'Guardando...'
                  : editandoId !== null
                    ? 'Guardar cambios'
                    : 'Agregar video'}
              </button>
              {editandoId !== null && (
                <button
                  type="button"
                  className="btn-pdf"
                  disabled={bloqueado}
                  onClick={limpiarFormulario}
                >
                  Cancelar edición
                </button>
              )}
            </div>
          </form>
        </section>
        <section
          className="dashboard-card gestion-video-list-card"
          aria-labelledby="video-list-title"
        >
          <div className="gestion-video-list-header">
            <h2 id="video-list-title">Catálogo</h2>
            <span className="record-count">{videos.length} videos</span>
          </div>
          <p className="gestion-video-list-hint" id="video-orden-ayuda">
            Define el recorrido de tus referidos. Los cambios de orden se
            guardan automáticamente.
          </p>
          {!cargando && videos.length === 0 ? (
            <p className="empty-state">
              Todavía no hay videos. Agrega el primero desde el formulario.
            </p>
          ) : (
            <div
              className="gestion-video-table-scroll"
              tabIndex={0}
              aria-label="Catálogo desplazable de videos"
            >
              <table>
                <thead>
                  <tr>
                    <th scope="col">Posición</th>
                    <th scope="col">Video</th>
                    <th scope="col">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {ordenarVideos(videos).map((video, index) => (
                    <tr key={video.id} aria-busy={!!video.pendiente}>
                      <td>
                        <div className="gestion-video-position">
                          <span>{String(index + 1).padStart(2, '0')}</span>
                          <div
                            className="gestion-video-order-actions"
                            aria-describedby="video-orden-ayuda"
                          >
                            <button
                              type="button"
                              disabled={bloqueado || index === 0}
                              onClick={() => moverVideo(video, -1)}
                              aria-label={`Subir ${video.titulo}`}
                              title="Subir una posición"
                            >
                              <svg
                                width="16"
                                height="16"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.8"
                                aria-hidden="true"
                              >
                                <path d="m6 12 6-6 6 6M12 6v14" />
                              </svg>
                            </button>
                            <button
                              type="button"
                              disabled={
                                bloqueado || index === videos.length - 1
                              }
                              onClick={() => moverVideo(video, 1)}
                              aria-label={`Bajar ${video.titulo}`}
                              title="Bajar una posición"
                            >
                              <svg
                                width="16"
                                height="16"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.8"
                                aria-hidden="true"
                              >
                                <path d="m6 12 6 6 6-6M12 18V4" />
                              </svg>
                            </button>
                          </div>
                        </div>
                      </td>
                      <td>
                        <strong>{video.titulo}</strong>
                        <a
                          href={video.url_youtube}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Ver en YouTube ↗
                        </a>
                        {video.pendiente && <small>Guardando...</small>}
                      </td>
                      <td>
                        <div className="gestion-video-row-actions">
                          <button
                            type="button"
                            className="btn-editar"
                            disabled={bloqueado || video.pendiente}
                            onClick={() => editar(video)}
                            aria-label={`Editar ${video.titulo}`}
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            className="btn-eliminar"
                            disabled={bloqueado || video.pendiente}
                            onClick={() => eliminar(video)}
                            aria-label={`Eliminar ${video.titulo}`}
                          >
                            Eliminar
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </section>
  )
}
