/**
 * useLookups
 *
 * Fetches countries (once, cached globally) and universities (per country).
 * Both are reference data that should not be re-fetched on every mount.
 */
import { useCallback } from 'react';
import client from './client.js';
import { useCachedFetch } from '../context/CacheContext.jsx';
import { asArray } from '../utils/asArray.js';

export function useLookups(selectedCountry = '') {
  const fetchCountries = useCallback(async () => {
    const { data } = await client.get('/lookups/countries');
    return data.data ?? [];
  }, []);

  const countryKey = 'lookups-countries';
  const { data: countries, error: countriesError, loading: loadingCountries, refetch: refetchCountries } = useCachedFetch(countryKey, fetchCountries, {
    staleTime: 300_000, // 5 minutes
  });

  const fetchUniversities = useCallback(async () => {
    const url = selectedCountry
      ? `/lookups/universities?country=${encodeURIComponent(selectedCountry)}`
      : '/lookups/universities';
    const { data } = await client.get(url);
    return data.data ?? [];
  }, [selectedCountry]);

  const uniKey = selectedCountry ? `lookups-universities-${selectedCountry}` : 'lookups-universities-all';
  const { data: universities, error: universitiesError, loading: loadingUniversities, refetch: refetchUniversities } = useCachedFetch(uniKey, fetchUniversities, {
    staleTime: 300_000, // 5 minutes
  });

  return {
    countries: asArray(countries),
    universities: asArray(universities),
    loadingCountries,
    loadingUniversities,
    // A failed list must not look like an empty one: callers show LookupErrorNotice with this Retry.
    lookupError: Boolean((countriesError && !countries) || (universitiesError && !universities)),
    retryLookups: () => Promise.all([refetchCountries(), refetchUniversities()]).catch(() => {}),
  };
}
