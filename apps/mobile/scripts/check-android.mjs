import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const read = (path) => readFileSync(path, 'utf8')
const manifest = read('android/app/src/main/AndroidManifest.xml')
const permissions = manifest.match(/<uses-permission\b[^>]*>/g) ?? []
for (const name of ['INTERNET', 'RECORD_AUDIO']) {
  const tag = permissions.find((value) =>
    value.includes('android.permission.' + name + '"')
  )
  assert.ok(
    tag && !tag.includes('tools:node="remove"'),
    name + ' missing or blocked in generated Android project'
  )
}
for (const name of ['CAMERA', 'POST_NOTIFICATIONS']) {
  assert.ok(
    !permissions.some(
      (tag) =>
        tag.includes('android.permission.' + name + '"') &&
        tag.includes('tools:node="remove"')
    ),
    name + ' blocked'
  )
}
const appId = read('maestro/smoke.yaml').match(/^appId: (.+)$/m)[1]
assert.ok(
  read('android/app/build.gradle').includes("applicationId '" + appId + "'")
)
const result = JSON.parse(
  execFileSync(
    'node_modules/.bin/expo-modules-autolinking',
    ['resolve', '--platform', 'android', '--json'],
    { encoding: 'utf8' }
  )
)
const classes = result.modules
  .flatMap((m) => m.projects ?? [])
  .flatMap((p) => p.modules ?? [])
  .map((m) => m.classifier)
for (const name of [
  'com.vibesboard.preview.VibesboardPreviewModule',
  'com.vibesboard.speech.VibesboardSpeechModule'
]) {
  assert.ok(classes.includes(name), name + ' not linked')
}
console.log(
  'Android manifest, smoke test app ID and native module discovery passed'
)
