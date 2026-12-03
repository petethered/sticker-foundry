import { expect, test } from 'vitest'
import { findQueues, queueState, submitPdf, submitRaw, type Runner } from '../../src/main/cups'

// Real lpstat output shape: an unrelated network printer plus two iColor queues, one paused.
const LPSTAT_V = `device for Office_Laser: dnssd://Office%20Laser._ipp._tcp.local./?uuid=00000000-0000-0000-0000-000000000000
device for UniNet_iColor250: usb://UniNet/iColor250?serial=0000001
device for UniNet_iColor250_2: usb://UniNet/iColor250?serial=0000001
`
const LPSTAT_P = `printer Office_Laser is idle.  enabled since Mon Nov 30 14:10:25 2026
printer UniNet_iColor250 disabled since Mon Nov 30 11:02:10 2026 -
	Paused
printer UniNet_iColor250_2 is idle.  enabled since Mon Nov 30 13:14:31 2026
`

type Call = { cmd: string; args: string[] }
function fakeRunner(reply: (c: Call) => { stdout?: string; stderr?: string; code?: number }): {
  run: Runner
  calls: Call[]
} {
  const calls: Call[] = []
  const run: Runner = async (cmd, args) => {
    const c = { cmd, args }
    calls.push(c)
    const r = reply(c)
    return { stdout: r.stdout ?? '', stderr: r.stderr ?? '', code: r.code ?? 0 }
  }
  return { run, calls }
}

test('findQueues returns only the UniNet/Primera queues with enabled flags', async () => {
  const { run } = fakeRunner((c) => ({ stdout: c.args.includes('-v') ? LPSTAT_V : LPSTAT_P }))
  expect(await findQueues(run)).toEqual([
    { name: 'UniNet_iColor250', uri: 'usb://UniNet/iColor250?serial=0000001', enabled: false },
    { name: 'UniNet_iColor250_2', uri: 'usb://UniNet/iColor250?serial=0000001', enabled: true }
  ])
})

test('findQueues returns no queues on a Mac with no printers, or with CUPS unreachable', async () => {
  const none = fakeRunner(() => ({ stderr: 'lpstat: No destinations added.', code: 1 }))
  expect(await findQueues(none.run)).toEqual([])
  const down = fakeRunner(() => ({ stderr: 'lpstat: Bad file descriptor', code: 1 }))
  expect(await findQueues(down.run)).toEqual([])
})

test('queueState reads idle, printing and disabled', async () => {
  const idle = fakeRunner(() => ({
    stdout: 'printer Q is idle.  enabled since Mon Nov 30 13:14:31 2026\n\tAlerts: none\n'
  }))
  expect((await queueState('Q', idle.run)).state).toBe('idle')
  const printing = fakeRunner(() => ({
    stdout:
      'printer Q now printing Q-12.  enabled since Mon Nov 30 2026\n\tSending data to printer.\n'
  }))
  expect(await queueState('Q', printing.run)).toEqual({
    state: 'printing',
    message: 'Sending data to printer.'
  })
  const disabled = fakeRunner(() => ({
    stdout: 'printer Q disabled since Mon Nov 30 2026 -\n\tPaused\n'
  }))
  expect(await queueState('Q', disabled.run)).toEqual({ state: 'disabled', message: 'Paused' })
})

test('submitRaw sends a raw job through /usr/bin/lp and returns the job id', async () => {
  const { run, calls } = fakeRunner(() => ({
    stdout: 'request id is UniNet_iColor250_2-236 (1 file(s))\n'
  }))
  const id = await submitRaw('UniNet_iColor250_2', new Uint8Array([1, 2, 3]), 't', run)
  expect(id).toBe('UniNet_iColor250_2-236')
  expect(calls[0].cmd).toBe('/usr/bin/lp')
  expect(calls[0].args.slice(0, 6)).toEqual(['-d', 'UniNet_iColor250_2', '-o', 'raw', '-t', 't'])
  expect(calls[0].args).toHaveLength(7)
})

test('submitPdf sets the custom media size and driver options', async () => {
  const { run, calls } = fakeRunner(() => ({
    stdout: 'request id is UniNet_iColor250_2-237 (1 file(s))\n'
  }))
  await submitPdf(
    'UniNet_iColor250_2',
    new Uint8Array([37]),
    'p',
    { lengthMm: 101.6, colorMatching: 'ICCDyeGlossPaper', quality: 2, saturation: 85 },
    run
  )
  const args = calls[0].args
  expect(args).toContain('media=Custom.306.00x288.00')
  expect(args).toContain('ColorMatching=ICCDyeGlossPaper')
  expect(args).toContain('PrintQuality=Quality2')
  expect(args).toContain('Saturation=85')
})

test('a failing lp rejects with its message', async () => {
  const { run } = fakeRunner(() => ({
    stderr: 'lp: The printer or class does not exist.\n',
    code: 1
  }))
  await expect(submitRaw('nope', new Uint8Array([1]), 't', run)).rejects.toThrow(
    'lp: The printer or class does not exist.'
  )
})

test('submitPdf refuses a color setting the driver does not offer, without calling lp', async () => {
  const { run, calls } = fakeRunner(() => ({ stdout: 'request id is q-1 (1 file(s))\n' }))
  await expect(
    submitPdf(
      'q',
      new Uint8Array([1]),
      'p',
      { lengthMm: 50, colorMatching: 'ICCDyeGlossPaper raw', quality: 2, saturation: 85 },
      run
    )
  ).rejects.toThrow(/color/i)
  await expect(
    submitPdf(
      'q',
      new Uint8Array([1]),
      'p',
      { lengthMm: 50, colorMatching: 'BestForPhotos', quality: 2, saturation: 300 },
      run
    )
  ).rejects.toThrow(/saturation/i)
  expect(calls).toHaveLength(0)
})
