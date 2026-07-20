import { existsSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

function candidatesFor(absolutePath) {
  const out = []
  if (absolutePath.endsWith('.js')) out.push(absolutePath.slice(0, -3) + '.ts')
  if (!extname(absolutePath)) {
    out.push(absolutePath + '.ts')
    out.push(join(absolutePath, 'index.ts'))
  }
  return out
}

export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context)
  } catch (error) {
    if (!specifier.startsWith('.') && !specifier.startsWith('file:')) throw error
    const parent = context.parentURL ? fileURLToPath(context.parentURL) : process.cwd()
    const absolute = specifier.startsWith('file:')
      ? fileURLToPath(specifier)
      : join(dirname(parent), specifier)

    for (const candidate of candidatesFor(absolute)) {
      if (!existsSync(candidate)) continue
      return nextResolve(pathToFileURL(candidate).href, context)
    }
    throw error
  }
}
