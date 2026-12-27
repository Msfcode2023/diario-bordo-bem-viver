const STORAGE_KEYS = {
  vehicles: "fleetpulse_vehicles_v1",
  trips: "fleetpulse_trips_v1",
  workshops: "fleetpulse_workshops_v1",
  fuelings: "fleetpulse_fuelings_v1"
};

function readList(key, fallback = []) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [...fallback];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [...fallback];
  } catch {
    return [...fallback];
  }
}

function writeList(key, data) {
  localStorage.setItem(key, JSON.stringify(data));
}

export async function loadQrMap() {
  try {
    const res = await fetch("./qr-codes/vehicles-qr-map.json", { cache: "no-store" });
    if (!res.ok) return {};
    return await res.json();
  } catch {
    return {};
  }
}

export function resolveVehicleFromQr(rawValue, vehicles = [], qrMap = {}) {
  const clean = String(rawValue || "").trim();
  if (!clean) return null;

  // 1. Correspondência direta no mapa de QR
  for (const [plate, code] of Object.entries(qrMap || {})) {
    if (String(code).toLowerCase() === clean.toLowerCase() || plate.toLowerCase() === clean.toLowerCase()) {
      return vehicles.find(v => (v.placa || v.plate || "").toLowerCase() === plate.toLowerCase()) || { placa: plate };
    }
  }

  // 2. Extrai placa Mercosul/antiga se vier URL ou texto
  const match = clean.toUpperCase().match(/[A-Z]{3}[0-9][A-Z0-9][0-9]{2}/);
  if (match) {
    const plate = match[0];
    return vehicles.find(v => (v.placa || v.plate || "").toUpperCase() === plate) || { placa: plate };
  }
  return null;
}

export function getLastArrivalKm(plate, trips = [], vehicles = []) {
  const normalized = String(plate || "").trim().toUpperCase();
  const vehicleTrips = trips
    .filter(t => String(t.placa || "").toUpperCase() === normalized)
    .map(t => Number(t.km_chegada ?? t.km_retorno ?? t.km_saida ?? 0))
    .filter(n => Number.isFinite(n) && n > 0);

  if (vehicleTrips.length > 0) {
    return Math.max(...vehicleTrips);
  }

  const v = vehicles.find(item => String(item.placa || item.plate || "").toUpperCase() === normalized);
  return Number(v?.km_atual ?? v?.km_inicial ?? 0) || 0;
}

export function hasOpenWorkshop(plate, workshops = []) {
  const normalized = String(plate || "").trim().toUpperCase();
  return workshops.some(w => String(w.placa || "").toUpperCase() === normalized && w.status !== "Concluída");
}

export function createTrip({ placa, motorista, destino, km_saida, saida_em, observacao }) {
  const trips = readList(STORAGE_KEYS.trips);
  const workshops = readList(STORAGE_KEYS.workshops);
  const cleanPlate = String(placa || "").trim().toUpperCase();

  if (hasOpenWorkshop(cleanPlate, workshops)) {
    throw new Error(`Veículo ${cleanPlate} está em oficina e não pode sair.`);
  }

  const trip = {
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    placa: cleanPlate,
    motorista: String(motorista || "").trim(),
    destino: String(destino || "").trim(),
    km_saida: Number(km_saida) || 0,
    km_chegada: null,
    km_rodado: 0,
    saida_em: saida_em || new Date().toISOString(),
    retorno_em: null,
    status: "Em viagem",
    observacao: String(observacao || "").trim()
  };

  trips.unshift(trip);
  writeList(STORAGE_KEYS.trips, trips);
  return trip;
}

export function finishTrip(tripId, { km_chegada, retorno_em, ocorrencia }) {
  const trips = readList(STORAGE_KEYS.trips);
  const idx = trips.findIndex(t => t.id === tripId);
  if (idx === -1) throw new Error("Viagem não encontrada.");

  const current = trips[idx];
  const endKm = Number(km_chegada);
  if (!Number.isFinite(endKm) || endKm < Number(current.km_saida || 0)) {
    throw new Error("KM de retorno deve ser maior ou igual ao KM de saída.");
  }

  trips[idx] = {
    ...current,
    km_chegada: endKm,
    km_rodado: endKm - Number(current.km_saida || 0),
    retorno_em: retorno_em || new Date().toISOString(),
    status: "Concluída",
    observacao: ocorrencia ? `${current.observacao ? current.observacao + " | " : ""}${ocorrencia}` : current.observacao
  };

  writeList(STORAGE_KEYS.trips, trips);

  // Atualiza KM atual do veículo
  const vehicles = readList(STORAGE_KEYS.vehicles);
  const vIdx = vehicles.findIndex(v => String(v.placa || "").toUpperCase() === current.placa);
  if (vIdx !== -1) {
    vehicles[vIdx] = { ...vehicles[vIdx], km_atual: Math.max(Number(vehicles[vIdx].km_atual || 0), endKm) };
    writeList(STORAGE_KEYS.vehicles, vehicles);
  }

  return trips[idx];
}

export function addWorkshopOrder(order) {
  const workshops = readList(STORAGE_KEYS.workshops);
  const item = {
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    placa: String(order.placa || "").trim().toUpperCase(),
    oficina: String(order.oficina || "").trim(),
    tipo: order.tipo || "Preventiva",
    descricao: String(order.descricao || "").trim(),
    km_entrada: Number(order.km_entrada) || 0,
    custo: Number(order.custo) || 0,
    entrada_em: order.entrada_em || new Date().toISOString(),
    saida_em: null,
    status: "Em oficina"
  };
  workshops.unshift(item);
  writeList(STORAGE_KEYS.workshops, workshops);
  return item;
}

export function closeWorkshopOrder(orderId, { custo, saida_em } = {}) {
  const workshops = readList(STORAGE_KEYS.workshops);
  const idx = workshops.findIndex(w => w.id === orderId);
  if (idx === -1) throw new Error("OS não encontrada.");

  workshops[idx] = {
    ...workshops[idx],
    custo: custo !== undefined && custo !== "" ? Number(custo) : workshops[idx].custo,
    saida_em: saida_em || new Date().toISOString(),
    status: "Concluída"
  };
  writeList(STORAGE_KEYS.workshops, workshops);
  return workshops[idx];
}

export function getDashboardMetrics() {
  const vehicles = readList(STORAGE_KEYS.vehicles);
  const trips = readList(STORAGE_KEYS.trips);
  const workshops = readList(STORAGE_KEYS.workshops);
  const fuelings = readList(STORAGE_KEYS.fuelings);

  const viagensAbertas = trips.filter(t => t.status !== "Concluída").length;
  const kmTotal = trips.reduce((acc, t) => acc + (Number(t.km_rodado) || 0), 0);
  const custoOficinas = workshops.reduce((acc, w) => acc + (Number(w.custo) || 0), 0);
  const custoCombustivel = fuelings.reduce((acc, f) => acc + (Number(f.total) || 0), 0);
  const oficinasAbertas = workshops.filter(w => w.status !== "Concluída").length;

  return {
    frotaTotal: vehicles.length,
    viagensAbertas,
    oficinasAbertas,
    kmTotal,
    custoOficinas,
    custoCombustivel,
    custoTotal: custoOficinas + custoCombustivel
  };
}

export function exportBackupJson() {
  const payload = {
    exportedAt: new Date().toISOString(),
    vehicles: readList(STORAGE_KEYS.vehicles),
    trips: readList(STORAGE_KEYS.trips),
    workshops: readList(STORAGE_KEYS.workshops),
    fuelings: readList(STORAGE_KEYS.fuelings)
  };
  return JSON.stringify(payload, null, 2);
}

export function importBackupJson(jsonText) {
  const data = JSON.parse(jsonText);
  if (Array.isArray(data.vehicles)) writeList(STORAGE_KEYS.vehicles, data.vehicles);
  if (Array.isArray(data.trips)) writeList(STORAGE_KEYS.trips, data.trips);
  if (Array.isArray(data.workshops)) writeList(STORAGE_KEYS.workshops, data.workshops);
  if (Array.isArray(data.fuelings)) writeList(STORAGE_KEYS.fuelings, data.fuelings);
}
