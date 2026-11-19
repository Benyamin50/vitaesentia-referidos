import { useEffect, useState } from 'react'
import { api } from '../../services/api'
import { getYouTubeId, ordenarVideos } from '../../utils/youtube'
import logoVitaesentia from '../../assets/vitaesentia-logo.png'
import './PaginaVideos.css'

function PortadaVideo({ youtubeId }) {
  const [calidad, setCalidad] = useState('maxresdefault')
  if (!calidad)
    return (
      <span className="playlist-cover-fallback" aria-hidden="true">
        V
      </span>
    )
  return (
    <img
      src={`https://img.youtube.com/vi/${youtubeId}/${calidad}.jpg`}
      alt=""
      width="320"
      height="180"
      loading="lazy"
      decoding="async"
      onLoad={(event) => {
        // Algunos videos devuelven una imagen de 120px cuando no existe maxres.
        if (
          calidad === 'maxresdefault' &&
          event.currentTarget.naturalWidth <= 120
        )
          setCalidad('hqdefault')
      }}
      onError={() =>
        setCalidad(calidad === 'maxresdefault' ? 'hqdefault' : null)
      }
    />
  )
}

export default function PaginaVideos() {
  const [videos, setVideos] = useState([])
  const [videoActivoId, setVideoActivoId] = useState(null)
  const [estado, setEstado] = useState('cargando')
  const [mensaje, setMensaje] = useState('Verificando acceso...')
  const [error, setError] = useState('')
  const [reintento, setReintento] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const token =
      new URLSearchParams(window.location.search).get('token') ||
      localStorage.getItem('video_token')
    const denegar = () => {
      localStorage.removeItem('video_token')
      setEstado('denegado')
    }
    if (!token) {
      denegar()
      return () => controller.abort()
    }
    setEstado('cargando')
    setMensaje('Verificando acceso...')
    setError('')
    const cargar = async () => {
      try {
        const acceso = await api.verificarVideoToken(token, {
          signal: controller.signal,
        })
        if (controller.signal.aborted) return
        if (acceso.valido !== true) {
          denegar()
          return
        }
        localStorage.setItem('video_token', token)
        setMensaje('Cargando videos...')
        const data = await api.getVideos({ token, signal: controller.signal })
        if (controller.signal.aborted) return
        if (data.some((video) => !getYouTubeId(video.url_youtube)))
          throw new Error('No se pudo preparar el catálogo de videos.')
        const catalogo = ordenarVideos(data)
        setVideos(catalogo)
        setVideoActivoId((actual) =>
          catalogo.some((video) => video.id === actual)
            ? actual
            : (catalogo[0]?.id ?? null),
        )
        setEstado('listo')
      } catch (err) {
        if (controller.signal.aborted) return
        if (err.status === 401 || err.status === 403) denegar()
        else {
          setError(err.message || 'No se pudieron cargar los videos.')
          setEstado('error')
        }
      }
    }
    cargar()
    return () => controller.abort()
  }, [reintento])

  const videoActivo =
    videos.find((video) => video.id === videoActivoId) || videos[0]
  const indiceActivo = videos.findIndex((video) => video.id === videoActivo?.id)

  return (
    <main className="videos-page" aria-label="Videos">
      <div className="videos-container">
        <header className="cinema-brandbar">
          <img src={logoVitaesentia} alt="Vitaesentia" />
        </header>
        {estado === 'cargando' && (
          <div className="videos-feedback" role="status">
            {mensaje}
          </div>
        )}
        {estado === 'denegado' && (
          <section className="videos-feedback" role="alert">
            <h2>Acceso no disponible</h2>
            <p>
              Abre el enlace que recibiste después de completar el formulario de
              referido.
            </p>
            <a href="https://www.vitaesentia.com/">Ir a la página principal</a>
          </section>
        )}
        {estado === 'error' && (
          <section className="videos-feedback" role="alert">
            <h2>No pudimos cargar los videos</h2>
            <p>{error}</p>
            <button
              type="button"
              onClick={() => setReintento((valor) => valor + 1)}
            >
              Reintentar
            </button>
          </section>
        )}
        {estado === 'listo' &&
          (videos.length === 0 ? (
            <section className="videos-feedback">
              <h2>Estamos preparando los videos</h2>
              <p>Vuelve a consultar este enlace más adelante.</p>
              <button
                type="button"
                onClick={() => setReintento((valor) => valor + 1)}
              >
                Actualizar videos
              </button>
            </section>
          ) : (
            <div className="cinema-layout">
              <section
                className="cinema-screen"
                aria-labelledby="video-actual-title"
              >
                <div className="youtube-frame-wrapper">
                  <iframe
                    key={videoActivo.id}
                    src={
                      'https://www.youtube.com/embed/' +
                      getYouTubeId(videoActivo.url_youtube) +
                      '?rel=0&playsinline=1'
                    }
                    title={videoActivo.titulo}
                    referrerPolicy="strict-origin-when-cross-origin"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                    allowFullScreen
                  />
                </div>
                <div
                  className="cinema-screen-caption"
                  aria-live="polite"
                  aria-atomic="true"
                >
                  <div>
                    <h2 id="video-actual-title">{videoActivo.titulo}</h2>
                  </div>
                  <span
                    className="cinema-position"
                    aria-label={`Video ${indiceActivo + 1} de ${videos.length}`}
                  >
                    {String(indiceActivo + 1).padStart(2, '0')}
                    <span> / {String(videos.length).padStart(2, '0')}</span>
                  </span>
                </div>
              </section>
              <aside
                className="cinema-playlist"
                aria-labelledby="playlist-title"
              >
                <div className="playlist-heading">
                  <div>
                    <h2 id="playlist-title">Lista de reproducción</h2>
                  </div>
                  <span className="playlist-count">{videos.length}</span>
                </div>
                <ol className="playlist-list">
                  {videos.map((video, index) => {
                    const activo = video.id === videoActivo.id
                    return (
                      <li key={video.id}>
                        <button
                          type="button"
                          className={`playlist-video${activo ? ' is-active' : ''}`}
                          aria-pressed={activo}
                          aria-label={`Reproducir ${video.titulo}`}
                          onClick={() => setVideoActivoId(video.id)}
                        >
                          <span className="playlist-cover">
                            <PortadaVideo
                              youtubeId={getYouTubeId(video.url_youtube)}
                            />
                            <span
                              className="playlist-number"
                              aria-hidden="true"
                            >
                              {String(index + 1).padStart(2, '0')}
                            </span>
                            {activo && (
                              <span
                                className="playlist-play-icon"
                                aria-hidden="true"
                              >
                                <svg
                                  width="14"
                                  height="14"
                                  viewBox="0 0 24 24"
                                  fill="currentColor"
                                >
                                  <path d="m9 5 11 7-11 7z" />
                                </svg>
                              </span>
                            )}
                          </span>
                          <span className="playlist-video-copy">
                            <strong>{video.titulo}</strong>
                            <span>
                              {activo ? 'Seleccionado' : 'Ver video'}
                              <span aria-hidden="true">
                                {activo ? ' ●' : ' ↗'}
                              </span>
                            </span>
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ol>
              </aside>
            </div>
          ))}
        <footer className="videos-footer">
          © {new Date().getFullYear()} · Desarrollado por igrafic360.net
        </footer>
      </div>
    </main>
  )
}
