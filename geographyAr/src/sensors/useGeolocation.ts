import { useCallback, useEffect, useState } from 'react';

export interface Fix {
  lat: number;
  lon: number;
  accuracy: number;
  altitude: number | null;
}

export function useGeolocation(epoch: number) {
  const [fix, setFix] = useState<Fix | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(false);
  const start = useCallback(() => setActive(true), []);
  const clear = useCallback(() => {
    setFix(null);
    setError(null);
  }, []);

  useEffect(() => {
    if (!active) return;
    if (!navigator.geolocation) {
      setError('This browser has no location service.');
      return;
    }
    const id = navigator.geolocation.watchPosition(
      ({ coords }) => {
        setError(null);
        setFix({ lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy, altitude: coords.altitude });
      },
      (e) => setError(e.message || 'Location unavailable.'),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [active, epoch]);

  return { fix, error, start, clear };
}
