import type { Material } from '../core/materials'
import { buildCutJob } from '../core/printer/cutjob'
import { PRINTABLE_WIDTH_MM } from '../core/printer/device'
import type { Project } from '../core/project/schema'
import { buildLabelPdf, labelCutPaths, type Background, type Label } from '../core/render/labelPdf'
import type { BuiltSticker } from '../core/sticker'
import type { PdfOptions } from './cups'

export interface JobIo {
  submitPdf: (queue: string, pdf: Uint8Array, title: string, opts: PdfOptions) => Promise<string>
  submitRaw: (queue: string, bytes: Uint8Array, title: string) => Promise<string>
  log: (msg: string) => void
}

const describe = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/**
 * Sends every label, copy by copy: the print through the driver, then the cut as a raw job.
 * A failed print stops everything, so a cut is never sent onto a label that wasn't printed.
 */
export async function sendLabels(
  queue: string,
  labels: Label[],
  stickers: Map<string, BuiltSticker>,
  material: Material,
  project: Pick<Project, 'mode' | 'copies' | 'colorMode'>,
  io: JobIo,
  background?: Background
): Promise<{ jobs: string[] }> {
  const jobs: string[] = []
  const colorMatching =
    project.colorMode === 'material' ? material.colorMatching : project.colorMode
  // Build and check every print and cut first, so a problem on any label stops the run before anything prints.
  const prepared: { pdf: Uint8Array | null; cut: Uint8Array | null; paths: number }[] = []
  for (let i = 0; i < labels.length; i++) {
    const label = labels[i]
    try {
      const paths = project.mode !== 'print' ? labelCutPaths(label, stickers) : []
      prepared.push({
        pdf: project.mode !== 'cut' ? await buildLabelPdf(label, stickers, background) : null,
        cut:
          project.mode !== 'print'
            ? buildCutJob(
                paths,
                { lengthMm: label.lengthMm, widthMm: PRINTABLE_WIDTH_MM },
                material.cut,
                material.calibration
              )
            : null,
        paths: paths.length
      })
    } catch (e) {
      throw new Error(`Could not prepare label ${i + 1}; nothing was sent: ${describe(e)}`, {
        cause: e
      })
    }
  }
  const total = labels.length * project.copies
  let n = 0
  for (let copy = 1; copy <= project.copies; copy++) {
    for (let i = 0; i < labels.length; i++) {
      const label = labels[i]
      const { pdf, cut, paths } = prepared[i]
      const name = `label ${i + 1}`
      n++
      io.log(
        `${name} of ${labels.length}, copy ${copy} of ${project.copies} (${n}/${total}): ${label.placed.length} stickers, ${label.lengthMm.toFixed(1)} mm`
      )
      if (pdf) {
        try {
          const id = await io.submitPdf(queue, pdf, `Sticker Foundry ${name}`, {
            lengthMm: label.lengthMm,
            colorMatching,
            quality: material.quality,
            saturation: material.saturation
          })
          jobs.push(id)
          io.log(`  print sent: ${id}`)
        } catch (e) {
          throw new Error(
            `Print failed on ${name} (copy ${copy}); nothing more was sent: ${describe(e)}`,
            { cause: e }
          )
        }
      }
      if (cut) {
        try {
          const id = await io.submitRaw(queue, cut, `Sticker Foundry cut ${name}`)
          jobs.push(id)
          io.log(`  cut sent: ${id} (${paths} paths)`)
        } catch (e) {
          throw new Error(
            `Cut failed on ${name} (copy ${copy}); nothing more was sent: ${describe(e)}`,
            { cause: e }
          )
        }
      }
    }
  }
  return { jobs }
}
