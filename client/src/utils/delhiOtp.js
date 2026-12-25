import { API } from '../config/api'
import { fetchVehicleInfo } from './vehicleInfo'

function getAuthHeaders() {
  const token = localStorage.getItem('authToken')
  return token ? { Authorization: `Bearer ${token}` } : {}
}

export async function createDelhiOtpRun(vehicleNumber, mobileNumber) {
  const rcDetails = await fetchVehicleInfo(vehicleNumber)
  const chassisNumber = String(rcDetails.chassisNumber || '').trim()

  if (!chassisNumber || chassisNumber.toUpperCase() === 'N/A') {
    throw new Error('RC Details did not return a chassis number required for Delhi OTP verification.')
  }

  const payload = {
    vehicleNumber: vehicleNumber.trim(),
    mobileNumber: mobileNumber.trim(),
    chassisNumber
  }
  const engineNumber = String(rcDetails.engineNumber || '').trim()
  if (engineNumber && engineNumber.toUpperCase() !== 'N/A') {
    payload.engineNumber = engineNumber
  }

  const response = await fetch(API.delhiOtp.createRun, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders()
    },
    body: JSON.stringify(payload)
  })
  const data = await response.json()

  if (!response.ok || !data.success) {
    throw new Error(data.message || 'Failed to initiate Delhi OTP flow')
  }

  return data
}
