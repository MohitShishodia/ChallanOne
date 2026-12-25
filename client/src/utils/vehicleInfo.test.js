import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchVehicleInfo } from './vehicleInfo'

describe('fetchVehicleInfo', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('includes the provider request ID when RC Details is unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false,
      status: 502,
      json: async () => ({
        success: false,
        message: 'Something went wrong! Please try again later.',
        externalResponse: { request_id: 'test-request-id' }
      })
    })))

    await expect(fetchVehicleInfo('DL1TEST1234')).rejects.toThrow(
      'Something went wrong! Please try again later. (Reference: test-request-id)'
    )
  })
})
