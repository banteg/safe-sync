// Builds dist/safe-sync.html: one self-contained file (no CDN, no server), so anyone can
// host it anywhere and signers can check its sha256 against the published one.
// Usage: bun scripts/build.ts [--serve]
import { createHash } from 'node:crypto'

const root = decodeURIComponent(new URL('..', import.meta.url).pathname)

/** The page, built from src. Tests that drive the app in a browser use it as it is, without writing dist. */
export async function build(): Promise<string> {
  const out = await Bun.build({ entrypoints: [`${root}src/app.ts`], minify: true, target: 'browser' })
  if (!out.success) throw new AggregateError(out.logs, 'build failed')
  const js = (await out.outputs[0].text()).replaceAll('</script', '<\\/script')
  // Keep typography and the app mark in the same verifiable file. No runtime font or CDN requests.
  const src = (name: string) => Bun.file(`${root}src/${name}`)
  const geist = `${root}node_modules/@fontsource-variable/geist`
  const font = await Bun.file(`${geist}/files/geist-latin-wght-normal.woff2`).bytes()
  const license = await Bun.file(`${geist}/LICENSE`).text()
  const styles = await Promise.all(['style', 'compose', 'review', 'settings'].map(name => src(`${name}.css`).text()))
  const css = `/* ${license} */\n` + styles.join('\n').replace('/*FONT*/', Buffer.from(font).toString('base64'))
  const mark = Buffer.from(await src('mark.svg').bytes()).toString('base64')
  return (await src('index.html').text()).replace('/*MARK*/', mark).replace('/*CSS*/', () => css).replace('/*JS*/', () => js)
}

if (import.meta.main) {
  const html = await build()
  await Bun.write(`${root}dist/safe-sync.html`, html)
  console.log(`dist/safe-sync.html  ${(html.length / 1024).toFixed(0)} KB  sha256 ${createHash('sha256').update(html).digest('hex')}`)
  if (process.argv.includes('--serve')) {
    const server = Bun.serve({ port: Number(process.env.PORT ?? 5173), fetch: () => new Response(Bun.file(`${root}dist/safe-sync.html`), { headers: { 'content-type': 'text/html' } }) })
    console.log(`serving on http://localhost:${server.port}`)
  }
}
