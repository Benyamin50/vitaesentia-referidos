import test from 'node:test'
import assert from 'node:assert/strict'
import { getYouTubeId, ordenarVideos, moverVideoEnCatalogo } from '../src/utils/youtube.js'

test('acepta los formatos de enlaces de YouTube admitidos por el backend', () => {
  for (const url of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3', 'youtu.be/dQw4w9WgXcQ', 'https://m.youtube.com/shorts/dQw4w9WgXcQ', 'https://youtube.com/live/dQw4w9WgXcQ', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ']) {
    assert.equal(getYouTubeId(url), 'dQw4w9WgXcQ')
  }
})

test('no admite esquemas, credenciales, dominios similares ni playlists', () => {
  for (const url of ['javascript:alert(1)', 'https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ', 'https://youtube.com@evil.test/watch?v=dQw4w9WgXcQ', 'https://evil.test@youtube.com/watch?v=dQw4w9WgXcQ', 'https://youtube.com/playlist?list=abc', 'https://youtu.be/no-id', '', null]) {
    assert.equal(getYouTubeId(url), '')
  }
})

test('ordenar no modifica el catálogo y respeta el orden numérico', () => {
  const videos = [{ id: 'a', orden: 10 }, { id: 'b', orden: 2 }]
  assert.equal(ordenarVideos(videos)[0].id, 'b')
  assert.equal(videos[0].id, 'a')
})

test('subir y bajar cambia posiciones y normaliza órdenes antiguos sin mutar el catálogo', () => {
  const videos = [{ id: 'c', orden: 12 }, { id: 'a', orden: 3 }, { id: 'b', orden: 3 }]
  const subidos = moverVideoEnCatalogo(videos, 'c', -1)
  assert.deepEqual(subidos, [{ id: 'a', orden: 0 }, { id: 'c', orden: 1 }, { id: 'b', orden: 2 }])
  assert.deepEqual(moverVideoEnCatalogo(subidos, 'a', 1), [{ id: 'c', orden: 0 }, { id: 'a', orden: 1 }, { id: 'b', orden: 2 }])
  assert.deepEqual(videos, [{ id: 'c', orden: 12 }, { id: 'a', orden: 3 }, { id: 'b', orden: 3 }])
})

test('no mueve fuera de los límites ni IDs inexistentes', () => {
  const videos = [{ id: 'a', orden: 0 }, { id: 'b', orden: 1 }]
  assert.equal(moverVideoEnCatalogo(videos, 'a', -1), null)
  assert.equal(moverVideoEnCatalogo(videos, 'b', 1), null)
  assert.equal(moverVideoEnCatalogo(videos, 'x', 1), null)
  assert.equal(moverVideoEnCatalogo(videos, 'a', 2), null)
  assert.equal(moverVideoEnCatalogo([], 'a', 1), null)
})
