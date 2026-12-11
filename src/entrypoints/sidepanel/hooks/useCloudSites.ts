import { useEffect, useState } from 'react';
import { loadCloudSites, watchCloudSites } from '@/lib/settings/cloud-sites';

/** Sites allowed to use the cloud; null while loading. */
export function useCloudSites(): string[] | null {
  const [sites, setSites] = useState<string[] | null>(null);
  useEffect(() => {
    let active = true;
    void loadCloudSites().then((value) => active && setSites(value));
    const unwatch = watchCloudSites(setSites);
    return () => {
      active = false;
      unwatch();
    };
  }, []);
  return sites;
}
