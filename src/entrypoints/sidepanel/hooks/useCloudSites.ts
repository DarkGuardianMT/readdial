import { useEffect, useState } from 'react';
import { loadCloudSites, watchCloudSites } from '@/lib/settings/cloud-sites';
import type { ProviderId } from '@/lib/settings/schema';

/** Sites allowed to send text to this provider; null while loading. */
export function useCloudSites(provider: ProviderId): string[] | null {
  const [loaded, setLoaded] = useState<{ provider: ProviderId; sites: string[] } | null>(null);
  useEffect(() => {
    let active = true;
    // A change that arrives while the first load is on its way is newer, and stays.
    let changed = false;
    const unwatch = watchCloudSites(provider, (sites) => {
      changed = true;
      setLoaded({ provider, sites });
    });
    void loadCloudSites(provider).then((sites) => active && !changed && setLoaded({ provider, sites }));
    return () => {
      active = false;
      unwatch();
    };
  }, [provider]);
  // Right after another provider was chosen the old one's list is still here: it is not for this one.
  return loaded?.provider === provider ? loaded.sites : null;
}
