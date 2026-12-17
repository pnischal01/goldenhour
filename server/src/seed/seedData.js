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
 * Seeds demo hospitals, ambulances, users, and historical sample incidents in Visakhapatnam (Vizag).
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
      name: 'King George Hospital (KGH)',
      address: 'Maharani Peta, Visakhapatnam',
      specialties: ['CARDIAC', 'TRAUMA', 'GENERAL'],
      totalBeds: 30,
      freeBeds: 14,
      totalIcuBeds: 10,
      freeIcuBeds: 5,
      acceptingPatients: true,
      location: { type: 'Point', coordinates: [83.3046, 17.7072] },
    },
    {
      name: 'Apollo Hospitals Health City',
      address: 'Arilova, Visakhapatnam',
      specialties: ['STROKE', 'CARDIAC', 'RESPIRATORY', 'GENERAL'],
      totalBeds: 24,
      freeBeds: 10,
      totalIcuBeds: 8,
      freeIcuBeds: 4,
      acceptingPatients: true,
      location: { type: 'Point', coordinates: [83.3175, 17.7645] },
    },
    {
      name: 'SevenHills Hospital',
      address: 'Rockdale Layout, Visakhapatnam',
      specialties: ['GENERAL', 'PEDIATRIC', 'RESPIRATORY'],
      totalBeds: 40,
      freeBeds: 18,
      totalIcuBeds: 8,
      freeIcuBeds: 3,
      acceptingPatients: true,
      location: { type: 'Point', coordinates: [83.3136, 17.7178] },
    },
    {
      name: 'CARE Hospitals Vizag',
      address: 'Ramnagar, Waltair Main Rd, Visakhapatnam',
      specialties: ['TRAUMA', 'CARDIAC', 'STROKE'],
      totalBeds: 20,
      freeBeds: 5,
      totalIcuBeds: 6,
      freeIcuBeds: 2,
      acceptingPatients: true,
      location: { type: 'Point', coordinates: [83.3108, 17.7215] },
    },
  ]);

  const adminUser = await User.create({
    name: 'Dispatch Admin',
    email: 'admin@goldenhour.demo',
    passwordHash,
    role: 'admin',
    phone: '+91-891-555-0100',
  });

  const requester1 = await User.create({
    name: 'Alex Rivera',
    email: 'requester@goldenhour.demo',
    passwordHash,
    role: 'requester',
    phone: '+91-891-555-0101',
  });

  const requester2 = await User.create({
    name: 'Maya Lin',
    email: 'requester2@goldenhour.demo',
    passwordHash,
    role: 'requester',
    phone: '+91-891-555-0102',
  });

  const ambulanceSpecs = [
    {
      callSign: 'AMB-101',
      vehicleType: 'ALS',
      coords: [83.3065, 17.7285], // Dwaraka Nagar
      driverName: 'Samira Patel',
      driverEmail: 'driver1@goldenhour.demo',
    },
    {
      callSign: 'AMB-102',
      vehicleType: 'ALS',
      coords: [83.3160, 17.7220], // Siripuram
      driverName: 'Jordan Vance',
      driverEmail: 'driver2@goldenhour.demo',
    },
    {
      callSign: 'AMB-103',
      vehicleType: 'BLS',
      coords: [83.3340, 17.7420], // MVP Colony
      driverName: 'Elena Rostova',
      driverEmail: 'driver3@goldenhour.demo',
    },
    {
      callSign: 'AMB-104',
      vehicleType: 'ALS',
      coords: [83.2350, 17.7440], // NAD Junction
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
      phone: '+91-891-555-0200',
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
      phone: '+91-891-555-0300',
      hospitalId: hospital._id,
    });
    hospitalUsers.push(hUser);
  }

  // Seed historical completed incidents across Visakhapatnam for analytics & hotspot visualization
  const now = Date.now();
  const historical = [
    {
      requesterId: requester2._id,
      emergencyType: 'CARDIAC',
      severity: 'CRITICAL',
      notes: 'Simulated historical cardiac case',
      address: 'Jagadamba Junction, Visakhapatnam',
      status: 'HANDED_OVER',
      location: { type: 'Point', coordinates: [83.3022, 17.7115] },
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
      address: 'Gajuwaka Main Rd, Visakhapatnam',
      status: 'HANDED_OVER',
      location: { type: 'Point', coordinates: [83.2140, 17.6905] },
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
      address: 'MVP Double Road, Visakhapatnam',
      status: 'HANDED_OVER',
      location: { type: 'Point', coordinates: [83.3360, 17.7405] },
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
      address: 'Maddilapalem Junction, Visakhapatnam',
      status: 'CANCELLED',
      location: { type: 'Point', coordinates: [83.3210, 17.7375] },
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
