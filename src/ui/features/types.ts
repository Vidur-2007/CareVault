// A feature module: one optional feature in its own folder (src/ui/features/<id>/), with its own
// routes and an on/off switch in Settings › Extra features. Removing a feature is deleting its
// folder and its one line in registry.ts.
import type { ComponentType, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

export interface FeatureRoute {
  /** Inside the app shell (with navigation and the app lock), e.g. '/agents'. */
  path: string;
  element: ReactNode;
}

export interface FeatureModule {
  /** Short, stable and unique: the key of its on/off switch. */
  id: string;
  title: string;
  /** One plain sentence for Settings › Extra features. */
  summary: string;
  /** On unless the family turns it off (or the build lists it in VITE_FEATURES_OFF). */
  defaultOn: boolean;
  /** Its pages. Empty for a module that adds to an existing screen instead (ask-followups: Ask). */
  routes: FeatureRoute[];
  /** A link under "More" on Home, when the feature is on. */
  home?: { to: string; label: string; detail: string; icon: LucideIcon };
  /**
   * Shown on every screen of the app shell while the feature is on, above the tab bar (for example
   * a tour bar). It must render nothing when it has nothing to show.
   */
  overlay?: ComponentType;
  /**
   * Removes what the module keeps in this browser outside the records (e.g. localStorage) for one
   * profile, or for every profile when profileId is null. Called when a profile is deleted or the
   * device is erased.
   */
  forget?: (profileId: string | null) => void;
  /**
   * The prefix of the localStorage keys where the module keeps its own data, so a backup saves
   * them with the records and a restore puts them back (backupExtras.ts).
   */
  stored?: string;
}
