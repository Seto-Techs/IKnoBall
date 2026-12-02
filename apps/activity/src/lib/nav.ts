/** The activity has five screens and no router: one state, one switch. */
export type Screen = 'home' | 'predictions' | 'lebronnect' | 'shotchart' | 'leaderboard';

export const SCREEN_TITLE: Record<Screen, string> = {
  home: 'Home',
  predictions: 'Predictions',
  lebronnect: 'Lebronnect',
  shotchart: 'Shot Chart',
  leaderboard: 'Leaderboard',
};
