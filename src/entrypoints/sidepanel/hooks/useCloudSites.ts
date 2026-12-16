import { useEffect, useState } from 'react';
import { loadCloudSites, watchCloudSites } from '@/lib/settings/cloud-sites';

/** Sites allowed to use the cloud; null while loading. */
export function useCloudSites(): string[] | null {
  const [sites, setSites] = useState<string[] | null>(null);
  useEffect(() => {
    let active = true;
    // A change that arrives while the first load is on its way is newer, and stays.
    let changed = false;
    const unwatch = watchCloudSites((value) => {
      changed = true;
      setSites(value);
    });
    void loadCloudSites().then((value) => active && !changed && setSites(value));
    return () => {
      active = false;
      unwatch();
    };
  }, []);
  return sites;
}
