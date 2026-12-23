// Which project a turn worked in, where the session was started in a folder full of projects.
import type { EngineInterface } from 'claude-code'

import { projectRoot } from './project'

/** What a folder of its own project usually holds. */
const MARKS = ['package.json', 'pyproject.toml', 'Cargo.toml', 'go.mod', 'composer.json', 'Gemfile', 'pubspec.yaml', '.claude-plugin/plugin.json']
const MAX_LOOKED = 60

const trimEnd = (path: string) => path.replace(/(?<=.)\/+$/, '')

/** An absolute path without `.` and `..`; a relative one starts at the root. */
function absolute(path: string, root: string, home: string): string {
  const from = path.startsWith('/') ? path : path === '~' || path.startsWith('~/') ? `${home}${path.slice(1)}` : `${root}/${path}`
  const parts: string[] = []
  for (const p of from.split('/')) {
    if (p === '..') parts.pop()
    else if (p && p !== '.') parts.push(p)
  }
  return `/${parts.join('/')}`
}

/** The folder and those above it up to the root, nearest first, without the root. */
function foldersUp(root: string, folder: string): string[] {
  if (!folder.startsWith(`${root}/`)) return []
  const parts = folder.slice(root.length + 1).split('/')
  if (parts.some(p => p === 'node_modules' || p === '.git')) return []
  return parts.map((_, i) => `${root}/${parts.slice(0, parts.length - i).join('/')}`)
}

async function hasOne($: EngineInterface, dir: string, names: readonly string[]): Promise<boolean> {
  for (const name of names) if (await $.fs.exists(`${dir}/${name}`).catch(() => false)) return true
  return false
}

/** The nearest repository, else the topmost folder that looks like a project. */
async function projectOf($: EngineInterface, folders: readonly string[], seen: Map<string, 'repo' | 'mark' | ''>): Promise<string | undefined> {
  let top: string | undefined
  for (const dir of folders) {
    let kind = seen.get(dir)
    if (kind === undefined) {
      if (seen.size >= MAX_LOOKED) return undefined
      kind = (await hasOne($, dir, ['.git'])) ? 'repo' : (await hasOne($, dir, MARKS)) ? 'mark' : ''
      seen.set(dir, kind)
    }
    if (kind === 'repo') return dir
    if (kind === 'mark') top = dir
  }
  return top
}

/**
 * The project's folder: the root where it is a project itself; else the one project the turn wrote files in, or
 * the one its commands went to. `isVague` where that says nothing, or names several.
 */
export async function findProject($: EngineInterface, root: string, did: { files: readonly string[]; folders: readonly string[] }): Promise<{ folder: string; isVague: boolean }> {
  const base = trimEnd(root)
  if (await hasOne($, base, ['.git', ...MARKS])) return { folder: base, isVague: false }
  const home = (await $.env.get('HOME').catch(() => undefined)) ?? ''
  const seen = new Map<string, 'repo' | 'mark' | ''>()
  for (const dirs of [did.files.map(f => f.replace(/\/[^/]*$/, '')), did.folders]) {
    const found = new Set<string>()
    for (const dir of new Set(dirs.map(d => absolute(d, base, home)))) {
      const project = await projectOf($, foldersUp(base, dir), seen)
      if (project) found.add(projectRoot(project))
    }
    if (found.size === 1) return { folder: [...found][0] as string, isVague: false }
    // Work in several projects belongs to none of them alone.
    if (found.size > 1) return { folder: base, isVague: false }
  }
  return { folder: base, isVague: true }
}
