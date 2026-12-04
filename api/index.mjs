import handleRequest from '../server/index.mjs'

export default function vercelHandler(request, response) {
  const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`)
  const originalPath = url.searchParams.get('__vercel_path')

  if (originalPath !== null) {
    const segments = originalPath.split('/')
    if (!originalPath.startsWith('/') || originalPath.includes('\\') || segments.includes('..')) {
      response.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' })
      response.end(JSON.stringify({ error: 'Caminho inválido.' }))
      return
    }

    const query = new URLSearchParams(url.searchParams)
    query.delete('__vercel_path')
    request.url = `/api${originalPath}${query.size ? `?${query}` : ''}`
  }

  return handleRequest(request, response)
}
