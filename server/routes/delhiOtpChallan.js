import express from 'express';
import {
  normalizeVehicleNumber,
  normalizeMobileNumber,
  isValidIndianMobile,
  normalizeLastFourDigits,
  isValidLastFourDigits
} from '../utils/normalize.js';
import {
  transformDelhiChallans,
  buildRunPollResult,
  mapOtpActionError
} from '../utils/challanTransform.js';
import {
  buildCreateRunPayload,
  buildActionRequestBody,
  extractRunEnvelope,
  formatChallanWalaError,
  ALLOWED_OTP_ACTIONS,
  isOtpSubmitAction,
  resolveActionsFromChallenge
} from '../utils/delhiOtpApi.js';
import { logChallanSearch } from '../utils/searchLogger.js';
import { syncRawChallans } from '../utils/challanSync.js';
import { optionalUserAuth } from '../middleware/userAuth.js';

const router = express.Router();

// Optional auth: populate req.user when a JWT token is present so that
// search logging can capture the calling user's email. Routes remain
// accessible to anonymous callers.
router.use(optionalUserAuth);

const CHALLANWALA_BASE_URL = 'https://api.challanwala.com/api/v1/corporate-api/challan-otp';
const CHALLANWALA_TOKEN = process.env.CHALLANWALA_TOKEN || '';

// APIClub — used for auto-fetching chassis/engine numbers from RC info
const APICLUB_BASE_URL = 'https://prod.apiclub.in/api/v1';
const APICLUB_API_KEY = process.env.APICLUB_API_KEY || '';

const OTP_SOURCE_CODE = 'DELHI_OTP';

const RC_FIELD_NAMES = {
  chassis: new Set([
    'vehiclechasi',
    'vehiclechasino',
    'vehiclechasinumber',
    'vehiclechasis',
    'vehiclechasisno',
    'vehiclechasisnumber',
    'vehiclechassis',
    'vehiclechassisno',
    'vehiclechassisnumber',
    'chasi',
    'chasino',
    'chasinumber',
    'chasis',
    'chasisno',
    'chasisnumber',
    'chassis',
    'chassisno',
    'chassisnumber'
  ]),
  engine: new Set([
    'vehicleengine',
    'vehicleengineno',
    'vehicleenginenumber',
    'engine',
    'engineno',
    'enginenumber'
  ])
};

function findRcField(data, fieldNames) {
  const pending = [data];
  const visited = new Set();

  while (pending.length > 0) {
    const record = pending.shift();
    if (!record || typeof record !== 'object' || visited.has(record)) continue;
    visited.add(record);

    for (const [key, value] of Object.entries(record)) {
      const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (fieldNames.has(normalizedKey) && value != null && String(value).trim()) {
        return value;
      }
      if (value && typeof value === 'object') pending.push(value);
    }
  }

  return '';
}

// In-memory cache: runId -> { chassisLast4, engineLast4, vehicleNumber }
// Stores RC details fetched during run creation so the SUBMIT_MOBILE action can reuse them.
const runRcCache = new Map();

/**
 * Fetch chassis and engine last-4 digits from RC API.
 * Returns { chassisLast4, engineLast4 } or undefined values on failure.
 */
async function fetchRcDetails(vehicleNumber) {
  try {
    console.log(`[DelhiOTP] Fetching RC info for chassis/engine: ${vehicleNumber}`);
    const response = await fetch(`${APICLUB_BASE_URL}/rc_info`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': APICLUB_API_KEY
      },
      body: JSON.stringify({ vehicleId: vehicleNumber }),
      signal: AbortSignal.timeout(25000)
    });

    const data = await response.json();

    if (!response.ok || !data || data.error || data.status === 'error') {
      console.warn('[DelhiOTP] RC API returned error, proceeding without chassis/engine:', data?.message || 'Unknown');
      return { chassisLast4: undefined, engineLast4: undefined };
    }

    // Log raw response keys for debugging
    console.log('[DelhiOTP] RC API raw response keys:', JSON.stringify(Object.keys(data)));

    const chassis = findRcField(data, RC_FIELD_NAMES.chassis);
    const engine = findRcField(data, RC_FIELD_NAMES.engine);

    console.log(`[DelhiOTP] Extracted — chassis: "${chassis}", engine: "${engine}"`);

    const chassisLast4 = normalizeLastFourDigits(chassis);
    const engineLast4 = normalizeLastFourDigits(engine);

    console.log(`[DelhiOTP] RC lookup result — chassis last 4: ${chassisLast4 || 'N/A'}, engine last 4: ${engineLast4 || 'N/A'}`);
    return { chassisLast4, engineLast4 };
  } catch (err) {
    console.warn('[DelhiOTP] RC API call failed, proceeding without chassis/engine:', err.message);
    return { chassisLast4: undefined, engineLast4: undefined };
  }
}

async function syncCompletedRunChallans(runData, envelope) {
  const responseBlock = envelope?.inner?.response || runData?.data?.response;
  const rawLists = [
    ...(Array.isArray(runData?.challans) ? runData.challans : []),
    ...(responseBlock?.pendingChallans || []),
    ...(responseBlock?.paidChallans || []),
    ...(responseBlock?.disposedChallans || [])
  ];
  const vehicleNumber = runData?.vehicleNumber || runData?.rcNumber || envelope?.rcNumber;
  if (!vehicleNumber || rawLists.length === 0) return;

  try {
    await syncRawChallans(vehicleNumber, rawLists, 'delhi_otp');
  } catch (err) {
    console.error('[DelhiOTP] Sync to DB failed:', err.message);
  }
}

function attachChallengeActions(result, envelope) {
  const actions = resolveActionsFromChallenge(envelope.interactiveChallenge);
  return Object.assign(result, actions);
}

function getAuthHeaders() {
  return {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${CHALLANWALA_TOKEN}`
  };
}

router.post('/runs', async (req, res) => {
  try {
    const { vehicleNumber, mobileNumber, chassisNumber, engineNumber } = req.body;

    if (!vehicleNumber || !mobileNumber) {
      return res.status(400).json({
        success: false,
        message: 'Vehicle number and mobile number are required'
      });
    }

    const normalizedVehicle = normalizeVehicleNumber(vehicleNumber);
    const normalizedMobile = normalizeMobileNumber(mobileNumber);

    if (!isValidIndianMobile(normalizedMobile)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid mobile number. Must be a valid 10-digit Indian mobile number.'
      });
    }

    const providedChassisLast4 = chassisNumber
      ? normalizeLastFourDigits(chassisNumber)
      : undefined;
    if (chassisNumber && (!providedChassisLast4 || !isValidLastFourDigits(providedChassisLast4))) {
      return res.status(422).json({
        success: false,
        message: 'RC Details returned an invalid chassis number for Delhi OTP verification.'
      });
    }

    console.log(`[DelhiOTP] Creating run for vehicle: ${normalizedVehicle}, mobile: ${normalizedMobile}`);

    const engineCandidate = normalizeLastFourDigits(engineNumber);
    const providedEngineLast4 = isValidLastFourDigits(engineCandidate) ? engineCandidate : undefined;
    const rcDetails = providedChassisLast4
      ? { chassisLast4: providedChassisLast4, engineLast4: providedEngineLast4 }
      : await fetchRcDetails(normalizedVehicle);
    const chassisLast4 = providedChassisLast4 || rcDetails.chassisLast4;
    const engineLast4 = providedEngineLast4 || rcDetails.engineLast4;

    if (!chassisLast4 || !isValidLastFourDigits(chassisLast4)) {
      return res.status(422).json({
        success: false,
        message: 'RC Details did not return a valid chassis number required for Delhi OTP verification.'
      });
    }

    const payload = buildCreateRunPayload({
      vehicleNumber: normalizedVehicle,
      mobileNumber: normalizedMobile,
      chassisNumber: chassisLast4,
      engineNumber: engineLast4
    });

    const response = await fetch(`${CHALLANWALA_BASE_URL}/runs`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload)
    });

    const data = await response.json();

    if (!response.ok || !data.success) {
      console.error('[DelhiOTP] Run creation failed:', data);
      return res.status(response.status || 502).json({
        success: false,
        message: formatChallanWalaError(data),
        error: data.error || data.errors || null
      });
    }

    const envelope = extractRunEnvelope(data.data);
    const actions = resolveActionsFromChallenge(envelope.interactiveChallenge);
    console.log(`[DelhiOTP] Run created: ${envelope.runId}`);

    // Cache RC details for this run so SUBMIT_MOBILE can reuse them
    if (envelope.runId) {
      runRcCache.set(envelope.runId, { chassisLast4, engineLast4, vehicleNumber: normalizedVehicle });
      // Auto-cleanup after 10 minutes
      const cleanupTimer = setTimeout(() => runRcCache.delete(envelope.runId), 10 * 60 * 1000);
      cleanupTimer.unref?.();
    }

    logChallanSearch(req, {
      vehicleNumber: normalizedVehicle,
      searchType: 'DELHI_OTP',
      status: 'success',
      challansFound: 0,
      metadata: { runId: envelope.runId, stage: 'run_created' }
    });

    return res.json({
      success: true,
      runId: envelope.runId,
      status: envelope.status,
      nextAction: envelope.interactiveChallenge?.nextAction || 'SUBMIT_MOBILE',
      nextOtpAction: actions.nextOtpAction,
      resendAction: actions.resendAction,
      cancelAction: actions.cancelAction,
      availableActions: actions.availableActions,
      message: data.message || 'Run created successfully'
    });

  } catch (error) {
    console.error('[DelhiOTP] Run creation error:', error);
    logChallanSearch(req, {
      vehicleNumber: req.body?.vehicleNumber || 'UNKNOWN',
      searchType: 'DELHI_OTP',
      status: 'failed',
      errorMessage: error.message
    });
    return res.status(500).json({
      success: false,
      message: 'Internal server error while creating Delhi OTP run',
      error: error.message
    });
  }
});

router.get('/runs/:runId', async (req, res) => {
  try {
    const { runId } = req.params;

    if (!runId) {
      return res.status(400).json({
        success: false,
        message: 'Run ID is required'
      });
    }

    console.log(`[DelhiOTP] Polling run: ${runId}`);

    const response = await fetch(`${CHALLANWALA_BASE_URL}/runs/${runId}`, {
      method: 'GET',
      headers: getAuthHeaders()
    });

    const data = await response.json();

    if (!response.ok || !data.success) {
      console.error('[DelhiOTP] Run poll failed:', data);
      return res.status(response.status || 502).json({
        success: false,
        message: formatChallanWalaError(data),
        error: data.error || data.errors || null
      });
    }

    const envelope = extractRunEnvelope(data.data);
    const pollResult = attachChallengeActions(buildRunPollResult(runId, data.data || {}, data.message, envelope), envelope);

    if (pollResult.status === 'COMPLETED') {
      await syncCompletedRunChallans(data.data || {}, envelope);
    }

    return res.json(pollResult);

  } catch (error) {
    console.error('[DelhiOTP] Run poll error:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error while polling Delhi OTP run',
      error: error.message
    });
  }
});

router.post('/runs/:runId/actions', async (req, res) => {
  try {
    const { runId } = req.params;
    const { action, payload } = req.body;

    if (!runId) {
      return res.status(400).json({
        success: false,
        message: 'Run ID is required'
      });
    }

    if (!action) {
      return res.status(400).json({
        success: false,
        message: 'Action is required'
      });
    }

    if (!ALLOWED_OTP_ACTIONS.includes(action)) {
      return res.status(400).json({
        success: false,
        message: `Invalid action. Must be one of: ${ALLOWED_OTP_ACTIONS.join(', ')}`
      });
    }

    if (isOtpSubmitAction(action) && (!payload?.otp || String(payload.otp).length < 4)) {
      return res.status(400).json({
        success: false,
        message: 'A valid OTP is required for OTP verification'
      });
    }

    console.log(`[DelhiOTP] Submitting action: ${action} for run: ${runId}`);

    // For SUBMIT_MOBILE, auto-inject cached RC details (chassis/engine last 4)
    let enrichedPayload = payload || {};
    if (action === 'SUBMIT_MOBILE') {
      const cached = runRcCache.get(runId);
      if (cached) {
        console.log(`[DelhiOTP] Injecting cached RC details for run ${runId}: chassis=${cached.chassisLast4}, engine=${cached.engineLast4}`);
        enrichedPayload = {
          ...enrichedPayload,
          chassisLast4: cached.chassisLast4,
          engineLast4: cached.engineLast4
        };
      } else if (enrichedPayload.vehicleNumber) {
        // Fallback: re-fetch from RC API if client sent vehicleNumber
        console.log(`[DelhiOTP] Cache miss for run ${runId}, re-fetching RC details`);
        const rcDetails = await fetchRcDetails(normalizeVehicleNumber(enrichedPayload.vehicleNumber));
        enrichedPayload = {
          ...enrichedPayload,
          chassisLast4: rcDetails.chassisLast4,
          engineLast4: rcDetails.engineLast4
        };
      }

      if (!enrichedPayload.chassisLast4 || !isValidLastFourDigits(enrichedPayload.chassisLast4)) {
        return res.status(422).json({
          success: false,
          message: 'RC Details did not return a valid chassis number required for Delhi OTP verification.'
        });
      }
    }

    const requestBody = buildActionRequestBody(action, enrichedPayload);

    const response = await fetch(`${CHALLANWALA_BASE_URL}/runs/${runId}/actions`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(requestBody)
    });

    const data = await response.json();

    if (!response.ok || !data.success) {
      console.error('[DelhiOTP] Action submission failed:', data);

      const mapped = mapOtpActionError(data, response.status);
      if (mapped) {
        return res.status(mapped.status).json(mapped.body);
      }

      return res.status(response.status || 502).json({
        success: false,
        message: formatChallanWalaError(data),
        error: data.error || data.errors || null
      });
    }

    const envelope = extractRunEnvelope(data.data);
    const pollResult = attachChallengeActions(
      buildRunPollResult(runId, data.data || {}, data.message || 'Action submitted successfully', envelope),
      envelope
    );

    if (pollResult.status === 'COMPLETED') {
      await syncCompletedRunChallans(data.data || {}, envelope);
    }

    return res.json(pollResult);

  } catch (error) {
    console.error('[DelhiOTP] Action submission error:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error while submitting action',
      error: error.message
    });
  }
});

export { transformDelhiChallans, ALLOWED_OTP_ACTIONS };
export default router;
