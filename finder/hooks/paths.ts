// Path logic for finder, kept free of `$` so it can be tested directly.

export const EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'mp4', 'mov', 'm4a', 'mp3', 'pdf', 'pptx', 'docx', 'html']
const MEDIA = new RegExp(`\\.(${EXTENSIONS.join('|')})$`, 'i')

export const isMedia = (path: string) => MEDIA.test(path)

const TOKEN = /'[^']*'|"(?:[^"\\]|\\.)*"|[^\s'"]+(?:(?:'[^']*'|"(?:[^"\\]|\\.)*")[^\s'"]*)*/g

const unquote = (t: string) => t.replace(/'([^']*)'|"((?:[^"\\]|\\.)*)"/g, (_, a, b) => a ?? b ?? '').replace(/\\(.)/g, '$1')

export const resolve = (path: string, base: string, home: string): string => {
  let p = path
  if (p === '~' || p.startsWith('~/')) p = home + p.slice(1)
  else if (!p.startsWith('/')) p = `${base.replace(/\/$/, '')}/${p.replace(/^\.\//, '')}`
  const out: string[] = []
  for (const part of p.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') out.pop()
    else out.push(part)
  }
  return `/${out.join('/')}`
}

// Every token of a Bash command that names a media or document file, resolved to an absolute path.
// No attempt is made to tell an input from an output: the caller keeps only what stat says changed
// during the session, which is the one test that holds for ffmpeg, a redirect, a chrome
// --screenshot=, a python script and anything else alike. A `cd` earlier in the same command moves
// the base the rest resolve against.
export const outputPaths = (command: string, cwd: string, home: string): string[] => {
  const found: string[] = []
  let base = cwd
  for (const segment of command.split(/&&|\|\||;|\n/)) {
    const tokens = (segment.match(TOKEN) ?? []).map(t => t.trim()).filter(Boolean)
    if (tokens[0] === 'cd' && tokens[1]) {
      base = resolve(unquote(tokens[1]), base, home)
      continue
    }
    for (const raw of tokens) {
      for (const piece of raw.replace(/^\d?&?>{1,2}/, '').split('=')) {
        const t = unquote(piece).replace(/[),]+$/, '')
        if (!t || t.includes('://') || t.includes('%') || t.includes('*') || t.includes('$') || !isMedia(t)) continue
        const abs = resolve(t, base, home)
        if (!found.includes(abs)) found.push(abs)
      }
    }
  }
  return found
}

// What a command handed to `open`: `open -R x`, `open x`, `open -a App x`. Any file or folder, not only
// media, since "open it in Finder" is about whatever was just shown. The last one wins in /finder.
export const openTargets = (command: string, cwd: string, home: string): string[] => {
  const found: string[] = []
  let base = cwd
  for (const segment of command.split(/&&|\|\||;|\n/)) {
    const tokens = (segment.match(TOKEN) ?? []).map(t => t.trim()).filter(Boolean)
    if (tokens[0] === 'cd' && tokens[1]) {
      base = resolve(unquote(tokens[1]), base, home)
      continue
    }
    if (tokens[0] !== 'open') continue
    for (let i = 1; i < tokens.length; i++) {
      const t = unquote(tokens[i]!)
      if (t === '|' || /^\d*[<>]/.test(t)) {
        if (/^\d*[<>]+&?$/.test(t)) i++
        if (t === '|') break
        continue
      }
      if (t === '-a' || t === '-b') {
        i++
        continue
      }
      if (!t || t.startsWith('-') || t.includes('://') || t.includes('*') || t.includes('$')) continue
      const abs = resolve(t, base, home)
      if (!found.includes(abs)) found.push(abs)
    }
  }
  return found
}

export type Stat = { path: string; size: number; mtimeMs: number }

// `stat -f '%z %m %N'`: size in bytes, mtime in epoch seconds, then the path, which may hold spaces.
export const parseStat = (stdout: string): Stat[] => {
  const out: Stat[] = []
  for (const line of stdout.split('\n')) {
    const m = /^(\d+) (\d+) (.+)$/.exec(line)
    if (m) out.push({ size: Number(m[1]), mtimeMs: Number(m[2]) * 1000, path: m[3]! })
  }
  return out
}

export const basename = (path: string) => path.slice(path.lastIndexOf('/') + 1)
