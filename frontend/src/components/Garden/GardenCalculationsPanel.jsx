import { useState } from 'react';
import {
  calculateFertilizerProductKg,
  calculateMeasuredYield,
  calculateSoilMoisture,
} from '../../utils/gardenCalculations';
import { createRecordId } from '../../hooks/useStableNow';
import './GardenCalculationsPanel.css';

const format = (value, digits = 2) => Number.isFinite(value) ? value.toFixed(digits) : '—';
const safeCalculate = (calculation) => {
  try {
    return calculation();
  } catch {
    return null;
  }
};

export default function GardenCalculationsPanel({ garden, saveGardenData }) {
  const [areaM2, setAreaM2] = useState(String(garden.areaM2 ?? ''));
  const [wetMassG, setWetMassG] = useState('');
  const [dryMassG, setDryMassG] = useState('');
  const [sampleVolumeCm3, setSampleVolumeCm3] = useState('');
  const [nutrientRequirementKgHa, setNutrientRequirementKgHa] = useState('');
  const [nutrientPercent, setNutrientPercent] = useState('');
  const [harvestKg, setHarvestKg] = useState('');
  const [message, setMessage] = useState('');

  const moisture = [wetMassG, dryMassG, sampleVolumeCm3].every((value) => value !== '')
    ? safeCalculate(() => calculateSoilMoisture({ wetMassG, dryMassG, sampleVolumeCm3 }))
    : null;
  const fertilizerKg = [areaM2, nutrientRequirementKgHa, nutrientPercent].every((value) => value !== '')
    ? safeCalculate(() => calculateFertilizerProductKg({ areaM2, nutrientRequirementKgHa, nutrientPercent }))
    : null;
  const measuredYield = [harvestKg, areaM2].every((value) => value !== '')
    ? safeCalculate(() => calculateMeasuredYield({ harvestKg, areaM2 }))
    : null;

  const saveArea = () => {
    const area = Number(areaM2);
    if (!Number.isFinite(area) || area <= 0) {
      setMessage('Enter a garden area greater than zero.');
      return;
    }
    saveGardenData({ areaM2: area });
    setMessage('Garden area saved.');
  };

  const saveMoisture = () => {
    if (!moisture) return;
    saveGardenData({
      lastSoilMoisture: {
        ...moisture,
        sampledAt: new Date().toISOString(),
      },
    });
    setMessage('Soil sample recorded.');
  };

  const recordHarvest = () => {
    if (!measuredYield) return;
    const record = {
      id: createRecordId(),
      harvestKg: Number(harvestKg),
      areaM2: Number(areaM2),
      ...measuredYield,
      recordedAt: new Date().toISOString(),
    };
    saveGardenData({
      areaM2: Number(areaM2),
      yieldRecords: [...(garden.yieldRecords || []), record],
    });
    setMessage('Measured harvest recorded.');
  };

  return (
    <section className="garden-calculations" aria-labelledby="garden-calculations-title">
      <div className="garden-calculations-heading">
        <div>
          <p className="garden-calculations-eyebrow">MEASUREMENTS & ESTIMATES</p>
          <h3 id="garden-calculations-title">Garden calculations</h3>
        </div>
        <p>Enter measurements or values from your soil test and fertilizer label. No agronomic rate is assumed.</p>
      </div>

      <label className="garden-calc-field garden-area-field">
        Garden area (m²)
        <input type="number" min="0.01" step="any" value={areaM2} onChange={(event) => setAreaM2(event.target.value)} placeholder="e.g. 12" />
      </label>
      <button type="button" className="garden-calc-save" onClick={saveArea}>Save garden area</button>

      <div className="garden-calc-grid">
        <article className="garden-calc-card">
          <h4>Soil moisture from a soil sample</h4>
          <p>Weigh a fresh soil sample, dry it to constant mass, and measure the sample volume. Water density is approximated as 1 g/cm³.</p>
          <div className="garden-calc-inputs">
            <NumberField label="Wet soil mass (g)" value={wetMassG} onChange={setWetMassG} />
            <NumberField label="Oven-dry soil mass (g)" value={dryMassG} onChange={setDryMassG} />
            <NumberField label="Sample volume (cm³)" value={sampleVolumeCm3} onChange={setSampleVolumeCm3} />
          </div>
          {moisture && (
            <div className="garden-calc-result" aria-live="polite">
              <strong>{format(moisture.volumetricPercent)}% volumetric water content</strong>
              <span>{format(moisture.gravimetricPercent)}% gravimetric · {format(moisture.waterMassG)} g water in sample</span>
            </div>
          )}
          {garden.lastSoilMoisture && (
            <p className="garden-calc-record">Last saved: {format(garden.lastSoilMoisture.volumetricPercent)}% VWC · {new Date(garden.lastSoilMoisture.sampledAt).toLocaleString()}</p>
          )}
          <button type="button" className="garden-calc-save" disabled={!moisture} onClick={saveMoisture}>Record this soil sample</button>
          <small>This is a sample measurement, not a live sensor reading or a crop-specific wet/dry diagnosis.</small>
        </article>

        <article className="garden-calc-card">
          <h4>Fertilizer product quantity</h4>
          <p>Use a nutrient requirement from a soil test or qualified adviser, and the nutrient percentage shown on the product label.</p>
          <div className="garden-calc-inputs">
            <NumberField label="Nutrient requirement (kg/ha)" value={nutrientRequirementKgHa} onChange={setNutrientRequirementKgHa} />
            <NumberField label="This nutrient on label (%)" value={nutrientPercent} onChange={setNutrientPercent} />
          </div>
          {fertilizerKg !== null && (
            <div className="garden-calc-result" aria-live="polite">
              <strong>{format(fertilizerKg, 3)} kg product for {format(Number(areaM2))} m²</strong>
              <span>Calculated product mass for the nutrient rate and label percentage you entered.</span>
            </div>
          )}
          <small>This converts a sourced nutrient target into product mass; it does not recommend a nutrient rate or fertilizer.</small>
        </article>

        <article className="garden-calc-card">
          <h4>Measured harvest yield</h4>
          <p>Record harvested mass and the exact area harvested to calculate your realized yield.</p>
          <div className="garden-calc-inputs">
            <NumberField label="Harvest mass (kg)" value={harvestKg} onChange={setHarvestKg} />
          </div>
          {measuredYield && (
            <div className="garden-calc-result" aria-live="polite">
              <strong>{format(measuredYield.kilogramsPerSquareMetre)} kg/m²</strong>
              <span>{format(measuredYield.tonnesPerHectare)} t/ha equivalent</span>
            </div>
          )}
          <button type="button" className="garden-calc-save" disabled={!measuredYield} onClick={recordHarvest}>Record measured harvest</button>
          <small>Historical measured yield only—not a scientifically calibrated forecast.</small>
          {(garden.yieldRecords || []).length > 0 && (
            <ul className="garden-yield-records">
              {garden.yieldRecords.slice(-3).reverse().map((record) => (
                <li key={record.id}>{format(record.harvestKg)} kg from {format(record.areaM2)} m² · {format(record.tonnesPerHectare)} t/ha · {new Date(record.recordedAt).toLocaleDateString()}</li>
              ))}
            </ul>
          )}
        </article>
      </div>
      {message && <p className="garden-calc-message" role="status">{message}</p>}
    </section>
  );
}

function NumberField({ label, value, onChange }) {
  return (
    <label className="garden-calc-field">
      {label}
      <input type="number" min="0" step="any" value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}
