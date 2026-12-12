import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { normaliseVariants } from '../index.js'

/** Run a body with a throwaway project directory. */
async function withProject(body) {
  const root = await mkdtemp(join(tmpdir(), 'clarity-variants-'))
  try {
    await mkdir(join(root, 'docs'), { recursive: true })
    await writeFile(join(root, 'docs', 'a.html'), '<!doctype html><h1>From disk</h1>', 'utf8')
    await writeFile(
      join(root, 'docs', 'notes.md'),
      '# Notes\n\n- one\n\n| a | b |\n| --- | --- |\n| c | d |\n',
      'utf8',
    )
    await writeFile(join(root, 'docs', 'pick.ts'), 'export const a = 1\nexport const b = 2\n', 'utf8')
    await writeFile(join(root, 'blank.md'), '   \n', 'utf8')
    await writeFile(join(root, 'blob.bin'), Buffer.from([1, 0, 2, 3]))
    await body(root)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

test('a variant reads its file and records the path it came from', async () => {
  await withProject(async (root) => {
    const [variant] = await normaliseVariants(
      [{ id: 'a', path: 'docs/a.html', note: 'The quieter one.', why: 'It keeps the page still.', recommended: true }],
      root,
    )
    assert.equal(variant.html, '<!doctype html><h1>From disk</h1>')
    assert.equal(variant.source, 'docs/a.html')
    assert.equal(variant.label, 'a.html', 'the label defaults to the file name')
    assert.equal(variant.note, 'The quieter one.')
    assert.equal(variant.why, 'It keeps the page still.', 'the why is kept on the variant it argues for')
    assert.equal(variant.recommended, true)
    assert.deepEqual(variant.real, [])
  })
})

test('a Markdown file arrives as prose', async () => {
  await withProject(async (root) => {
    const [variant] = await normaliseVariants([{ id: 'a', path: 'docs/notes.md', why: 'Prose reads here.', recommended: true }], root)
    assert.match(variant.html, /<h1>Notes<\/h1>/)
    assert.match(variant.html, /<ul>\s*<li>one<\/li>\s*<\/ul>/)
    assert.match(variant.html, /<table>[\s\S]*<td>c<\/td>[\s\S]*<\/table>/, 'a table reaches the panel intact')
  })
})

test('a source file arrives as numbered source carrying its path', async () => {
  await withProject(async (root) => {
    const [variant] = await normaliseVariants([{ id: 'a', path: 'docs/pick.ts', why: 'The source is the decision.', recommended: true }], root)
    assert.match(variant.html, /data-path="docs\/pick\.ts"/)
    assert.match(variant.html, /export const a = 1/)
  })
})

test('an absolute path inside the project is reported relative to it', async () => {
  await withProject(async (root) => {
    const [variant] = await normaliseVariants(
      [{ id: 'a', path: join(root, 'docs', 'a.html'), why: 'The absolute path resolves inside.', recommended: true }],
      root,
    )
    assert.equal(variant.source, 'docs/a.html')
  })
})

test('a variant that names no file is refused, and so is inline HTML', async () => {
  await assert.rejects(
    () => normaliseVariants([{ id: 'a', label: 'A', why: 'Not a file.', recommended: true }]),
    /path must be a non-empty string/,
  )
  await assert.rejects(
    () => normaliseVariants([{ id: 'a', html: '<h1>A</h1>', why: 'Inline HTML.', recommended: true }], process.cwd()),
    /variants\[0\]\.html is not a field|path must be a non-empty string/,
  )
})

test('a field the schema does not declare is refused rather than dropped', async () => {
  await withProject(async (root) => {
    await assert.rejects(
      () => normaliseVariants([{ id: 'a', path: 'docs/a.html', source: 'docs/a.html', why: 'A path.', recommended: true }], root),
      /variants\[0\]\.source is not a field/,
    )
  })
})

test('unreadable, empty, and binary files are refused', async () => {
  await withProject(async (root) => {
    await assert.rejects(
      () => normaliseVariants([{ id: 'a', path: 'docs/missing.html', why: 'Missing.', recommended: true }], root),
      /could not be read: .*missing\.html/,
    )
    await assert.rejects(
      () => normaliseVariants([{ id: 'a', path: 'blank.md', why: 'Blank.', recommended: true }], root),
      /is empty/,
    )
    await assert.rejects(
      () => normaliseVariants([{ id: 'a', path: 'blob.bin', why: 'Binary.', recommended: true }], root),
      /is not a text file/,
    )
  })
})

test('every variant carries its own why, and a missing one is refused', async () => {
  await withProject(async (root) => {
    await assert.rejects(
      () => normaliseVariants([{ id: 'a', path: 'docs/a.html', recommended: true }], root),
      /variants\[0\]\.why must be a non-empty string/,
    )
    await assert.rejects(
      () => normaliseVariants([{ id: 'a', path: 'docs/a.html', why: '   ', recommended: true }], root),
      /variants\[0\]\.why must be a non-empty string/,
      'a why of whitespace argues nothing',
    )
    await assert.rejects(
      () =>
        normaliseVariants(
          [
            { id: 'a', path: 'docs/a.html', why: 'A.', recommended: true },
            { id: 'b', path: 'docs/notes.md' },
          ],
          root,
        ),
      /variants\[1\]\.why must be a non-empty string/,
      'the variant that is not recommended still has to say why it exists',
    )
  })
})

test('recommended is a boolean, and exactly one variant sets it true', async () => {
  await withProject(async (root) => {
    const both = [
      { id: 'a', path: 'docs/a.html', why: 'A.', recommended: true },
      { id: 'b', path: 'docs/notes.md', why: 'B.', recommended: true },
    ]
    await assert.rejects(
      () => normaliseVariants(both, root),
      /exactly one variant must set recommended:true; 2 do/,
    )

    const none = [
      { id: 'a', path: 'docs/a.html', why: 'A.' },
      { id: 'b', path: 'docs/notes.md', why: 'B.', recommended: false },
    ]
    await assert.rejects(
      () => normaliseVariants(none, root),
      /exactly one variant must set recommended:true; none does/,
    )

    const one = [
      { id: 'a', path: 'docs/a.html', why: 'A.', recommended: false },
      { id: 'b', path: 'docs/notes.md', why: 'B.', recommended: true },
    ]
    const [a, b] = await normaliseVariants(one, root)
    assert.equal(a.recommended, false)
    assert.equal(b.recommended, true, 'the one true flag is the round recommendation')

    await assert.rejects(
      () => normaliseVariants([{ id: 'a', path: 'docs/a.html', why: 'A.', recommended: 'yes' }], root),
      /variants\[0\]\.recommended must be a boolean/,
    )
  })
})

test('the retired recommendation string is refused rather than read as a why', async () => {
  await withProject(async (root) => {
    await assert.rejects(
      () =>
        normaliseVariants(
          [{ id: 'a', path: 'docs/a.html', recommendation: 'It is the smaller change.' }],
          root,
        ),
      /variants\[0\]\.recommendation is not a field/,
      'a breaking schema change: the old field fails loudly instead of silently becoming the why',
    )
  })
})
