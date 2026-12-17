import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import {
  User,
  Ambulance,
  Hospital,
  Incident,
  IncidentEvent,
} from '../models/index.js';
import {
  createSosIncident,
  expireAndReassignOffer,
  acceptOffer,
  transitionIncidentStatus,
} from './dispatchService.js';
import { respondToHospitalRequest } from './hospitalService.js';
import { AppError } from '../utils/errors.js';

/**
 * Runs a self-contained, tagged (isDemo: true) simulation scenario for Admin Demo Mode:
 * SOS -> Ignored Offer (Timeout) -> Auto-Reassignment -> Hospital Pre-Alert & Acceptance -> Handover.
 * Disabled in production.
 */
export async function runAdminDemoScenario() {
  if (process.env.NODE_ENV === 'production') {
    throw new AppError('Demo mode is disabled in production', 403, 'DEMO_DISABLED');
  }

  // Clean up previous tagged demo run records only
  await Promise.all([
    IncidentEvent.deleteMany({ isDemo: true }),
    Incident.deleteMany({ isDemo: true }),
    Ambulance.deleteMany({ isDemo: true }),
    Hospital.deleteMany({ isDemo: true }),
    User.deleteMany({ isDemo: true }),
  ]);

  const demoSecretHash = await bcrypt.hash(crypto.randomBytes(16).toString('hex'), 6);
  const runSuffix = crypto.randomBytes(4).toString('hex');

  const demoHospital = await Hospital.create({
    name: 'Demo Vizag Trauma & Cardiac Hospital',
    address: 'Beach Rd Demo Sector, Visakhapatnam',
    specialties: ['CARDIAC', 'TRAUMA', 'GENERAL'],
    totalBeds: 12,
    freeBeds: 6,
    totalIcuBeds: 4,
    freeIcuBeds: 3,
    acceptingPatients: true,
    isDemo: true,
    location: { type: 'Point', coordinates: [83.318, 17.716] },
  });

  const [demoReq, demoDrv1, demoDrv2, demoHospStaff] = await User.create([
    {
      name: 'Demo Citizen',
      email: `demo-req-${runSuffix}@demo.local`,
      passwordHash: demoSecretHash,
      role: 'requester',
      isDemo: true,
    },
    {
      name: 'Demo Driver 1',
      email: `demo-drv1-${runSuffix}@demo.local`,
      passwordHash: demoSecretHash,
      role: 'driver',
      isDemo: true,
    },
    {
      name: 'Demo Driver 2',
      email: `demo-drv2-${runSuffix}@demo.local`,
      passwordHash: demoSecretHash,
      role: 'driver',
      isDemo: true,
    },
    {
      name: 'Demo Hospital Coordinator',
      email: `demo-hosp-${runSuffix}@demo.local`,
      passwordHash: demoSecretHash,
      role: 'hospital',
      hospitalId: demoHospital._id,
      isDemo: true,
    },
  ]);

  // DEMO-AMB-1 is closest to the demo SOS; DEMO-AMB-2 is second closest
  const [demoAmb1, demoAmb2] = await Ambulance.create([
    {
      callSign: `DEMO-AMB-1-${runSuffix}`,
      driverId: demoDrv1._id,
      vehicleType: 'ALS',
      status: 'AVAILABLE',
      isDemo: true,
      location: { type: 'Point', coordinates: [83.31, 17.72] },
    },
    {
      callSign: `DEMO-AMB-2-${runSuffix}`,
      driverId: demoDrv2._id,
      vehicleType: 'ALS',
      status: 'AVAILABLE',
      isDemo: true,
      location: { type: 'Point', coordinates: [83.315, 17.725] },
    },
  ]);

  demoDrv1.ambulanceId = demoAmb1._id;
  demoDrv2.ambulanceId = demoAmb2._id;
  await Promise.all([demoDrv1.save(), demoDrv2.save()]);

  const steps = [];

  // 1. SOS created -> offered to nearest tagged demo unit (DEMO-AMB-1) with short timeout
  const offered1 = await createSosIncident({
    requesterId: demoReq._id,
    isDemo: true,
    lng: 83.3102,
    lat: 17.7202,
    emergencyType: 'CARDIAC',
    severity: 'CRITICAL',
    address: 'Demo Sector, Visakhapatnam',
    notes: 'Guided Admin Demo Scenario (tagged demo data)',
    patientDetails: {
      ageGroup: 'ADULT',
      consciousness: 'VERBAL',
      breathing: 'LABORED',
    },
    offerTimeoutMs: 60,
  });
  steps.push({
    step: 'SOS_AND_FIRST_OFFER',
    detail: `SOS offered to ${offered1.offeredAmbulanceId?.callSign}`,
  });

  // 2. First offer ignored -> expires -> reassigned to DEMO-AMB-2
  await new Promise((r) => setTimeout(r, 90));
  const reassigned = await expireAndReassignOffer(offered1._id, { offerTimeoutMs: 10000 });
  steps.push({
    step: 'IGNORED_OFFER_REASSIGNED',
    detail: `First offer timed out; reassigned to ${reassigned.offeredAmbulanceId?.callSign}`,
  });

  // 3. Second driver accepts -> auto pre-alerts Demo Hospital
  const assigned = await acceptOffer({
    incidentId: reassigned._id,
    driverUser: demoDrv2,
  });
  steps.push({
    step: 'ASSIGNED_AND_PREALERTED',
    detail: `Accepted by ${demoAmb2.callSign}; hospital pre-alerted (${assigned.requestedHospitalId?.name})`,
  });

  // 4. Hospital accepts & reserves ICU bed
  const hospAccepted = await respondToHospitalRequest({
    incidentId: assigned._id,
    decision: 'ACCEPT',
    actor: demoHospStaff,
  });
  steps.push({
    step: 'HOSPITAL_ACCEPTED',
    detail: `${hospAccepted.assignedHospitalId?.name} reserved ${hospAccepted.bedReservedType} bed`,
  });

  // 5. Driver arrives, transports, and completes handover
  await transitionIncidentStatus({
    incidentId: assigned._id,
    nextStatus: 'ARRIVED',
    actor: demoDrv2,
  });
  await transitionIncidentStatus({
    incidentId: assigned._id,
    nextStatus: 'TRANSPORTING',
    actor: demoDrv2,
  });
  const finalIncident = await transitionIncidentStatus({
    incidentId: assigned._id,
    nextStatus: 'HANDED_OVER',
    actor: demoDrv2,
  });
  steps.push({
    step: 'HANDED_OVER',
    detail: `Transport completed and handed over (${finalIncident.status})`,
  });

  // Tag generated events for easy filtering/cleanup
  await IncidentEvent.updateMany({ incidentId: finalIncident._id }, { $set: { isDemo: true } });
  const events = await IncidentEvent.find({ incidentId: finalIncident._id }).sort({ createdAt: 1 });

  return {
    incident: finalIncident,
    events,
    steps,
  };
}
