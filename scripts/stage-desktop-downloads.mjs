import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const root = process.cwd()
const outDir = path.join(root, 'public', 'downloads')
fs.mkdirSync(outDir, { recursive: true })

const version = '0.1.0'
const candidates = [
  {
    kind: 'setup',
    src: path.join(root, 'src-tauri/target/release/bundle/nsis/Farm Calculator_0.1.0_x64-setup.exe'),
    destName: 'FarmCalculator-' + version + '-x64-setup.exe',
  },
  {
    kind: 'msi',
    src: path.join(root, 'src-tauri/target/release/bundle/msi/Farm Calculator_0.1.0_x64_en-US.msi'),
    destName: 'FarmCalculator-' + version + '-x64.msi',
  },
  {
    kind: 'portable',
    src: path.join(root, 'src-tauri/target/release/farm-calculator.exe'),
    destName: 'FarmCalculator-' + version + '-x64-portable.exe',
  },
]

function sha256File(filePath) {
  const hash = crypto.createHash('sha256')
  hash.update(fs.readFileSync(filePath))
  return hash.digest('hex')
}

const files = []
for (const c of candidates) {
  if (!fs.existsSync(c.src)) {
    console.log('skip missing', c.src)
    continue
  }
  const dest = path.join(outDir, c.destName)
  fs.copyFileSync(c.src, dest)
  const stat = fs.statSync(dest)
  const sha256 = sha256File(dest)
  files.push({
    kind: c.kind,
    name: c.destName,
    path: '/downloads/' + c.destName,
    size: stat.size,
    sha256,
  })
  fs.writeFileSync(dest + '.sha256', sha256 + '  ' + c.destName + '\n')
  console.log(c.kind, c.destName, sha256, stat.size)
}

const setup = files.find((f) => f.kind === 'setup') || null
const portable = files.find((f) => f.kind === 'portable') || files.find((f) => f.kind === 'msi') || null
const latest = {
  version,
  generatedAt: new Date().toISOString(),
  platform: 'windows-x64',
  setup,
  portable,
  files,
}
fs.writeFileSync(path.join(outDir, 'latest.json'), JSON.stringify(latest, null, 2) + '\n')
fs.writeFileSync(path.join(outDir, 'checksums.json'), JSON.stringify({ version, files }, null, 2) + '\n')

const envLines = [
  'NEXT_PUBLIC_DESKTOP_VERSION=' + version,
  setup ? 'NEXT_PUBLIC_DESKTOP_SETUP_URL=' + setup.path : '',
  portable ? 'NEXT_PUBLIC_DESKTOP_PORTABLE_URL=' + portable.path : '',
  setup ? 'NEXT_PUBLIC_DESKTOP_SHA256=' + setup.sha256 : '',
].filter(Boolean)
fs.writeFileSync(path.join(outDir, 'site.env'), envLines.join('\n') + '\n')
console.log('done files=', files.length)