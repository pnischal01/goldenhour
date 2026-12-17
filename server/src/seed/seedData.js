import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import {
  User,
  Ambulance,
  Hospital,
  Incident,
  IncidentEvent,
} from '../models/index.js';
import { env } from '../config/env.js';

/**
 * Seeds demo hospitals, ambulances, users, and historical sample incidents.
 * Safe to call repeatedly: skips when users already exist unless force=true.
 */
export async function seedDatabase({ force = false, silent = false } = {}) {
  const existingCount = await User.countDocuments();
  if (!force && existingCount > 0) {
    return { seeded: false, reason: 'Database already populated' };
  }

  if (force) {
    await Promise.all([
      IncidentEvent.deleteMany({}),
      Incident.deleteMany({}),
      Ambulance.deleteMany({}),
      Hospital.deleteMany({}),
      User.deleteMany({}),
    ]);
  }

  const password = env.demoPassword || crypto.randomBytes(9).toString('base64url');
  const passwordHash = await bcrypt.hash(password, 10);

  const hospitals = await Hospital.insertMany([
    {
      name: 'Metro Cardiac & Trauma Center',
      address: '450 Mission St, Central District',
      specialties: ['CARDIAC', 'TRAUMA', 'GENERAL'],
      totalBeds: 30,
      freeBeds: 14,
      totalIcuBeds: 10,
      freeIcuBeds: 5,
      acceptingPatients: true,
      location: { type: 'Point', coordinates: [-122.404, 37.789] },
    },
    {
      name: 'Bayview Neuro & Stroke Institute',
      address: '1200 Van Ness Ave, Civic Hub',
      specialties: ['STROKE', 'RESPIRATORY', 'GENERAL'],
      totalBeds: 24,
      freeBeds: 10,
      totalIcuBeds: 8,
      freeIcuBeds: 4,
      acceptingPatients: true,
      location: { type: 'Point', coordinates: [-122.421, 37.786] },
    },
    {
      name: 'Harbor General & Pediatric Hospital',
      address: '890 Embarcadero Rd, Waterfront',
      specialties: ['GENERAL', 'PEDIATRIC', 'RESPIRATORY'],
      totalBeds: 40,
      freeBeds: 18,
      totalIcuBeds: 8,
      freeIcuBeds: 3,
      acceptingPatients: true,
      location: { type: 'Point', coordinates: [-122.392, 37.795] },
    },
    {
      name: 'Southside Emergency Surgical Center',
      address: '2100 Potrero Ave, South Sector',
      specialties: ['TRAUMA', 'CARDIAC', 'STROKE'],
      totalBeds: 20,
      freeBeds: 5,
      totalIcuBeds: 6,
      freeIcuBeds: 2,
      acceptingPatients: true,
      location: { type: 'Point', coordinates: [-122.405, 37.756] },
    },
  ]);

  const adminUser = await User.create({
    name: 'Dispatch Admin',
    email: 'admin@goldenhour.demo',
    passwordHash,
    role: 'admin',
    phone: '+1-555-0100',
  });

  const requester1 = await User.create({
    name: 'Alex Rivera',
    email: 'requester@goldenhour.demo',
    passwordHash,
    role: 'requester',
    phone: '+1-555-0101',
  });

  const requester2 = await User.create({
    name: 'Maya Lin',
    email: 'requester2@goldenhour.demo',
    passwordHash,
    role: 'requester',
    phone: '+1-555-0102',
  });

  const ambulanceSpecs = [
    {
      callSign: 'AMB-101',
      vehicleType: 'ALS',
      coords: [-122.415, 37.778],
      driverName: 'Samira Patel',
      driverEmail: 'driver1@goldenhour.demo',
    },
    {
      callSign: 'AMB-102',
      vehicleType: 'ALS',
      coords: [-122.401, 37.783],
      driverName: 'Jordan Vance',
      driverEmail: 'driver2@goldenhour.demo',
    },
    {
      callSign: 'AMB-103',
      vehicleType: 'BLS',
      coords: [-122.428, 37.771],
      driverName: 'Elena Rostova',
      driverEmail: 'driver3@goldenhour.demo',
    },
    {
      callSign: 'AMB-104',
      vehicleType: 'ALS',
      coords: [-122.398, 37.764],
      driverName: 'Marcus Cole',
      driverEmail: 'driver4@goldenhour.demo',
    },
  ];

  const driverUsers = [];
  const ambulances = [];
  for (const spec of ambulanceSpecs) {
    const driver = await User.create({
      name: spec.driverName,
      email: spec.driverEmail,
      passwordHash,
      role: 'driver',
      phone: '+1-555-0200',
    });

    const ambulance = await Ambulance.create({
      callSign: spec.callSign,
      driverId: driver._id,
      vehicleType: spec.vehicleType,
      status: 'AVAILABLE',
      location: { type: 'Point', coordinates: spec.coords },
      lastLocationAt: new Date(),
    });

    driver.ambulanceId = ambulance._id;
    await driver.save();

    driverUsers.push(driver);
    ambulances.push(ambulance);
  }

  const hospitalUsers = [];
  for (let i = 0; i < hospitals.length; i += 1) {
    const hospital = hospitals[i];
    const hUser = await User.create({
      name: `${hospital.name} Coordinator`,
      email: `hospital${i + 1}@goldenhour.demo`,
      passwordHash,
      role: 'hospital',
      phone: '+1-555-0300',
      hospitalId: hospital._id,
    });
    hospitalUsers.push(hUser);
  }

  // Seed historical completed incidents for analytics & hotspot visualization
  const now = Date.now();
  const historical = [
    {
      requesterId: requester2._id,
      emergencyType: 'CARDIAC',
      severity: 'CRITICAL',
      notes: 'Simulated historical cardiac case',
      address: 'Market St & 5th St',
      status: 'HANDED_OVER',
      location: { type: 'Point', coordinates: [-122.408, 37.784] },
      assignedAmbulanceId: ambulances[0]._id,
      assignedHospitalId: hospitals[0]._id,
      hospitalStatus: 'ACCEPTED',
      bedReservedType: 'ICU',
      createdAt: new Date(now - 3600_000 * 5),
      offeredAt: new Date(now - 3600_000 * 5 + 2_000),
      assignedAt: new Date(now - 3600_000 * 5 + 12_000),
      arrivedAt: new Date(now - 3600_000 * 5 + 240_000),
      transportingAt: new Date(now - 3600_000 * 5 + 360_000),
      handedOverAt: new Date(now - 3600_000 * 5 + 780_000),
    },
    {
      requesterId: requester2._id,
      emergencyType: 'TRAUMA',
      severity: 'HIGH',
      notes: 'Simulated historical trauma case',
      address: '16th St & Mission St',
      status: 'HANDED_OVER',
      location: { type: 'Point', coordinates: [-122.419, 37.765] },
      assignedAmbulanceId: ambulances[1]._id,
      assignedHospitalId: hospitals[3]._id,
      hospitalStatus: 'ACCEPTED',
      bedReservedType: 'REGULAR',
      createdAt: new Date(now - 3600_000 * 3),
      offeredAt: new Date(now - 3600_000 * 3 + 3_000),
      assignedAt: new Date(now - 3600_000 * 3 + 18_000),
      arrivedAt: new Date(now - 3600_000 * 3 + 310_000),
      transportingAt: new Date(now - 3600_000 * 3 + 420_000),
      handedOverAt: new Date(now - 3600_000 * 3 + 900_000),
    },
    {
      requesterId: requester1._id,
      emergencyType: 'STROKE',
      severity: 'CRITICAL',
      notes: 'Simulated historical stroke case',
      address: 'Geary Blvd & Polk St',
      status: 'HANDED_OVER',
      location: { type: 'Point', coordinates: [-122.419, 37.786] },
      assignedAmbulanceId: ambulances[2]._id,
      assignedHospitalId: hospitals[1]._id,
      hospitalStatus: 'ACCEPTED',
      bedReservedType: 'ICU',
      createdAt: new Date(now - 3600_000 * 2),
      offeredAt: new Date(now - 3600_000 * 2 + 1_500),
      assignedAt: new Date(now - 3600_000 * 2 + 9_000),
      arrivedAt: new Date(now - 3600_000 * 2 + 190_000),
      transportingAt: new Date(now - 3600_000 * 2 + 300_000),
      handedOverAt: new Date(now - 3600_000 * 2 + 620_000),
    },
    {
      requesterId: requester2._id,
      emergencyType: 'OTHER',
      severity: 'MODERATE',
      notes: 'False alarm simulation',
      address: 'Folsom St & 8th St',
      status: 'CANCELLED',
      location: { type: 'Point', coordinates: [-122.411, 37.773] },
      createdAt: new Date(now - 3600_000),
      cancelledAt: new Date(now - 3600_000 + 25_000),
    },
  ];

  const createdHistorical = await Incident.insertMany(historical);
  const events = createdHistorical.map((inc) => ({
    incidentId: inc._id,
    eventType: 'SEEDED_HISTORY',
    fromStatus: null,
    toStatus: inc.status,
    actorId: adminUser._id,
    actorRole: 'admin',
    metadata: { seeded: true },
  }));
  await IncidentEvent.insertMany(events);

  const accounts = [
    { role: 'admin', email: adminUser.email },
    { role: 'requester', email: requester1.email },
    { role: 'requester', email: requester2.email },
    ...driverUsers.map((d) => ({ role: 'driver', email: d.email })),
    ...hospitalUsers.map((h) => ({ role: 'hospital', email: h.email })),
  ];

  if (!silent) {
    console.log('\n=== GoldenHour Seeded Demo Accounts (Simulation Only) ===');
    console.log(`Password for all demo accounts: ${password}`);
    for (const acc of accounts) {
      console.log(`  [${acc.role.padEnd(9)}] ${acc.email}`);
    }
    console.log('==========================================================\n');
  }

  return {
    seeded: true,
    password,
    accounts,
    hospitals,
    ambulances,
  };
}
