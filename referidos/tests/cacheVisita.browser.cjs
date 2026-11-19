// Regresión en navegador. Iniciar Vite antes de ejecutar este archivo con Node.
// Requiere Playwright; PLAYWRIGHT_MODULE permite indicar su ubicación.
// APP_URL y CHROME_PATH son opcionales. Todas las llamadas al backend son simuladas.
const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')

const appUrl = process.env.APP_URL || 'http://127.0.0.1:5174'
const keyB = 'referidos_user_1_colaborador'
const initialRows = [
  { id: 45, referido_nombre: 'Cliente compartido', estado: 'Agendado', observaciones: 'Nota inicial', fecha_scan: '2026-11-10T10:00:00Z' },
  { id: 46, referido_nombre: 'Cliente eliminado', estado: '', observaciones: '', fecha_scan: '2026-11-11T10:00:00Z' },
]

async function run() {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || undefined,
  })
  const errors = []
  const calls = []
  const gates = []
  const rows = {
    ADMIN: [],
    OWN: initialRows.map(row => ({ ...row })),
    OTHER: [{ id: 88, referido_nombre: 'Cliente de otro colaborador', estado: 'Cocinado', observaciones: 'Nota vigente', fecha_scan: '2026-11-12T10:00:00Z' }],
  }
  let offlineB = false

  const nav = (page, name) => page.locator('.sidebar-nav').getByRole('button', { name, exact: typeof name === 'string' })
  const disk = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), keyB)
  const reads = (user, pathname) => calls.filter(call => call.user === user && call.method === 'GET' && (!pathname || call.pathname === pathname)).length
  function hold(user, method, pathname) {
    let start, finish
    const started = new Promise(resolve => { start = resolve })
    const result = new Promise(resolve => { finish = resolve })
    gates.push({ user, method, pathname, start, result, used: false })
    return { started, reply: (status = 200) => finish(status) }
  }
  async function client(user, codigo, rol, id) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
    await context.addInitScript(({ codigo, rol, id }) => {
      if (localStorage.getItem('_fixtureSeeded')) return
      localStorage.setItem('_fixtureSeeded', '1')
      for (const [key, value] of Object.entries({
        admin_token: 'authenticated', colaborador_codigo: codigo,
        colaborador_rol: rol, colaborador_id: id, colaborador_nombre: codigo,
      })) localStorage.setItem(key, value)
      localStorage.setItem(`referidos_user_${id}_${rol}`, JSON.stringify({
        version: 1,
        referidos: { [codigo]: [{ id: 9999, referido_nombre: 'CACHE OBSOLETA', estado: 'Contactado' }], 'id:2': [{ id: 9998, referido_nombre: 'OTRA CACHE OBSOLETA' }] },
        ultimoIds: { [codigo]: 9999, 'id:2': 9998 },
      }))
    }, { codigo, rol, id })
    const page = await context.newPage()
    page.on('pageerror', error => errors.push(error.message))
    page.on('dialog', dialog => dialog.accept())
    await page.route('https://fonts.googleapis.com/**', route => route.abort())
    await page.route('https://vitaesentia-referidos.onrender.com/**', async route => {
      const req = route.request(), url = new URL(req.url()), method = req.method()
      calls.push({ user, method, pathname: url.pathname, cursor: url.searchParams.get('ultimo_id') })
      const gate = gates.find(item => !item.used && item.user === user && item.method === method && item.pathname === url.pathname)
      if (gate) {
        gate.used = true
        gate.start()
        const status = await gate.result
        if (status >= 400) return route.fulfill({ status, json: { error: 'Fallo simulado' } })
      }
      if (url.pathname === '/colaboradores') {
        return route.fulfill({ json: [
          { id: 99, nombre: 'Administrador', ...(rol === 'admin' ? { codigo_unico: 'ADMIN' } : {}), total_referidos: rows.ADMIN.length },
          { id: 1, nombre: 'Propietario', codigo_unico: 'OWN', total_referidos: rows.OWN.length },
          { id: 2, nombre: 'Equipo', ...(rol === 'admin' ? { codigo_unico: 'OTHER' } : {}), total_referidos: rows.OTHER.length },
        ] })
      }
      if (url.pathname === '/videos') return route.fulfill({ json: [
        { id: 'v1', titulo: 'Contenido', url_youtube: 'https://youtu.be/dQw4w9WgXcQ', orden: 0 },
        { id: 'v2', titulo: 'Contenido adicional', url_youtube: 'https://youtu.be/M7lc1UVf-VE', orden: 1 },
      ] })
      if (url.pathname.endsWith('/referidos')) {
        assert.equal(url.searchParams.get('ultimo_id'), '0')
        assert.equal(req.headers().authorization, `Bearer ${codigo}`)
        if (user === 'B' && offlineB) return route.fulfill({ status: 502, json: { error: 'Sin conexión simulada' } })
        const group = url.pathname.includes('/id/') ? 'OTHER' : decodeURIComponent(url.pathname.split('/')[2])
        const data = rows[group]
        assert.ok(data, url.pathname)
        return route.fulfill(data.length ? { json: data } : { status: 204 })
      }
      if (method === 'PUT' && url.pathname.startsWith('/referidos/')) {
        const refId = Number(url.pathname.split('/').at(-1))
        for (const [group, list] of Object.entries(rows))
          rows[group] = list.map(row => row.id === refId ? { ...row, ...req.postDataJSON() } : row)
        return route.fulfill({ json: { success: true } })
      }
      throw new Error('Petición inesperada: ' + method + ' ' + url.pathname)
    })
    return { context, page }
  }

  try {
    const { page: a } = await client('A', 'ADMIN', 'admin', '99')
    const { page: b } = await client('B', 'OWN', 'colaborador', '1')
    const initial = hold('B', 'GET', '/colaboradores/OWN/referidos')
    await b.goto(appUrl)
    await initial.started
    await nav(b, 'Mis Referidos').click()
    assert.equal(await b.locator('.referido-card').count(), 0)
    assert.ok(!(await b.locator('body').innerText()).includes('CACHE OBSOLETA'))
    assert.deepEqual((await disk(b)).referidos, {})
    initial.reply()
    await b.locator('#estado-45').waitFor()
    assert.equal(await b.locator('#estado-45').inputValue(), 'Agendado')
    assert.equal(reads('B', '/colaboradores/OWN/referidos'), 1)

    await a.goto(appUrl)
    await nav(a, /^Colaboradores/).click()
    await a.getByRole('button', { name: 'Abrir ficha de Propietario', exact: true }).click()
    await a.locator('#estado-45').selectOption('Vendido')
    await a.locator('#observaciones-45').fill('Actualizado por el usuario A')
    await a.locator('.referido-card').filter({ hasText: 'Cliente compartido' }).getByRole('button', { name: 'Guardar cambios', exact: true }).click()
    await a.getByText('Cambios guardados', { exact: true }).waitFor()
    assert.equal(rows.OWN.find(row => row.id === 45).estado, 'Vendido')
    const beforeTabs = reads('B')
    await nav(b, 'Resumen').click()
    await nav(b, 'Mis Referidos').click()
    assert.equal(await b.locator('#estado-45').inputValue(), 'Agendado')
    assert.equal(reads('B'), beforeTabs)

    rows.OWN = [rows.OWN.find(row => row.id === 45), {
      id: 47, referido_nombre: 'Cliente nuevo', estado: 'Contactado', observaciones: 'Alta nueva', fecha_scan: '2026-11-16T10:00:00Z',
    }]
    const reload = hold('B', 'GET', '/colaboradores/OWN/referidos')
    await b.reload()
    await reload.started
    await nav(b, 'Mis Referidos').click()
    assert.equal(await b.locator('.referido-card').count(), 0)
    reload.reply()
    await b.locator('#estado-47').waitFor()
    assert.equal(await b.locator('#estado-45').inputValue(), 'Vendido')
    assert.equal(await b.locator('#observaciones-45').inputValue(), 'Actualizado por el usuario A')
    assert.equal(await b.locator('#estado-46').count(), 0)
    assert.deepEqual((await disk(b)).referidos.OWN.map(row => row.id), [47, 45])
    console.log('OK: entrada ignora caché; F5 refleja edición de otro usuario, altas y bajas.')

    await b.locator('#observaciones-45').fill('Borrador local')
    const afterReload = reads('B')
    await nav(b, 'Resumen').click()
    await nav(b, 'Mis Referidos').click()
    assert.equal(await b.locator('#observaciones-45').inputValue(), 'Borrador local')
    assert.equal((await disk(b)).referidos.OWN.find(row => row.id === 45).observaciones, 'Actualizado por el usuario A')
    assert.equal(reads('B'), afterReload)
    const failedSave = hold('B', 'PUT', '/referidos/45')
    await b.locator('.referido-card').filter({ hasText: 'Cliente compartido' }).getByRole('button', { name: 'Guardar cambios', exact: true }).click()
    await failedSave.started
    assert.equal((await disk(b)).referidos.OWN.find(row => row.id === 45).observaciones, 'Borrador local')
    failedSave.reply(502)
    await b.getByText('Se restauraron los valores guardados', { exact: true }).waitFor()
    assert.equal(await b.locator('#observaciones-45').inputValue(), 'Actualizado por el usuario A')
    assert.equal((await disk(b)).referidos.OWN.find(row => row.id === 45).observaciones, 'Actualizado por el usuario A')

    await nav(b, /^Colaboradores/).click()
    await b.getByRole('button', { name: 'Abrir ficha de Equipo', exact: true }).click()
    await b.locator('.referido-card').filter({ hasText: 'Nota vigente' }).waitFor()
    assert.equal(await b.locator('.referido-card select, .referido-card textarea').count(), 0)
    const beforeForeignTabs = reads('B')
    await nav(b, 'Resumen').click()
    await nav(b, /^Colaboradores/).click()
    await b.getByRole('button', { name: 'Abrir ficha de Equipo', exact: true }).click()
    assert.equal(reads('B'), beforeForeignTabs)
    assert.equal(reads('B', '/colaboradores/id/2/referidos'), 1)
    await nav(b, /^Colaboradores/).click()
    const beforePdf = reads('B')
    const [download] = await Promise.all([
      b.waitForEvent('download'),
      b.getByRole('button', { name: 'Descargar PDF', exact: true }).click(),
    ])
    assert.ok(download.suggestedFilename().endsWith('.pdf'))
    assert.equal(await download.failure(), null)
    assert.equal(reads('B'), beforePdf)
    console.log('OK: navegación instantánea sin consultas; conserva borradores, permisos y rollback persistido.')

    rows.OWN = []
    await b.reload()
    await nav(b, 'Mis Referidos').click()
    await b.getByText('Todavía no hay referidos registrados.', { exact: true }).waitFor()
    assert.deepEqual((await disk(b)).referidos.OWN, [])
    assert.equal((await disk(b)).ultimoIds.OWN, 0)
    const emptyReads = reads('B')
    await nav(b, 'Resumen').click()
    await nav(b, 'Mis Referidos').click()
    assert.equal(reads('B'), emptyReads)

    rows.OWN = [initialRows[0]]
    offlineB = true
    await b.reload()
    await nav(b, 'Mis Referidos').click()
    await b.getByRole('alert').filter({ hasText: 'Sin conexión simulada' }).waitFor()
    assert.equal(await b.locator('.referido-card').count(), 0)
    offlineB = false
    await b.getByRole('button', { name: 'Reintentar', exact: true }).click()
    await b.locator('#estado-45').waitFor()
    console.log('OK: 204 reemplaza por vacío; error de carga no restaura datos obsoletos y permite reintentar.')

    for (const section of ['Resumen', /^Colaboradores/, 'Mis Referidos', 'Videos']) {
      await nav(a, section).click()
      assert.equal(await a.getByRole('button', { name: 'Actualizar datos', exact: true }).count(), 0)
    }
    await a.locator('.gestion-videos tbody tr').first().waitFor()
    const videosReads = reads('A', '/videos')
    await nav(a, 'Resumen').click()
    await nav(a, 'Videos').click()
    assert.equal(reads('A', '/videos'), videosReads)
    const failedOrder = hold('A', 'PUT', '/videos/v2')
    failedOrder.reply(502)
    const failedCompensation = hold('A', 'PUT', '/videos/v2')
    failedCompensation.reply(502)
    await a.getByRole('button', { name: 'Bajar Contenido', exact: true }).click()
    await a.getByRole('alert').filter({ hasText: 'Vuelve a abrir esta sección' }).waitFor()
    assert.equal(reads('A', '/videos'), videosReads)
    assert.equal(await a.getByRole('button', { name: 'Agregar video', exact: true }).isDisabled(), true)
    await nav(a, 'Resumen').click()
    await nav(a, 'Videos').click()
    await a.getByRole('alert').waitFor({ state: 'hidden' })
    assert.equal(reads('A', '/videos'), videosReads + 1)
    await a.reload()
    await nav(a, 'Videos').click()
    await a.locator('.gestion-videos tbody tr').first().waitFor()
    assert.equal(reads('A', '/videos'), videosReads + 2)

    await b.waitForLoadState('networkidle')
    const idleReads = reads('B')
    await b.clock.install()
    await b.clock.fastForward('10:00')
    await b.evaluate(() => {
      window.dispatchEvent(new Event('focus'))
      document.dispatchEvent(new Event('visibilitychange'))
    })
    assert.equal(reads('B'), idleReads)
    await b.getByRole('button', { name: /Cerrar Sesión/ }).click()
    await b.waitForURL('**/login')
    assert.equal(await b.evaluate(() => localStorage.length), 0)
    assert.deepEqual(errors, [])
    assert.ok(calls.filter(call => call.cursor !== null).every(call => call.cursor === '0'))
    console.log('OK: sin botón Actualizar datos, sin TTL/polling; catálogo fresco tras F5 y logout limpia caché.')
  } finally {
    await browser.close()
  }
}

run().catch(error => { console.error(error); process.exitCode = 1 })
