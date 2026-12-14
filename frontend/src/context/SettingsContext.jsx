import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import api from '../services/api';

const SettingsContext = createContext(null);

export function SettingsProvider({ children }) {
  const [settings, setSettings] = useState({
    hospital_name: 'MedCore General & Specialty Hospital',
    tagline: 'Compassionate Clinical Excellence',
    currency_symbol: '$',
    currency_code: 'USD',
    timezone: 'America/New_York',
    tax_rate_default: 5,
    logo_url: null,
  });

  const refreshSettings = useCallback(async () => {
    try {
      const res = await api.get('/settings/hospital');
      if (res.data?.settings) setSettings(res.data.settings);
    } catch {
      // keep defaults
    }
  }, []);

  useEffect(() => {
    refreshSettings();
  }, [refreshSettings]);

  const formatMoney = useCallback(
    (amount) => {
      const sym = settings?.currency_symbol || '$';
      return `${sym}${Number(amount || 0).toLocaleString(undefined, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;
    },
    [settings]
  );

  return (
    <SettingsContext.Provider value={{ settings, setSettings, refreshSettings, formatMoney }}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  return useContext(SettingsContext);
}
