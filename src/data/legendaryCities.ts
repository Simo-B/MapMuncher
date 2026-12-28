export interface LegendaryCity {
  id: string;
  label: string;
  city: string;
  vibe: string;
  lat: number;
  lng: number;
}

export const LEGENDARY_CITIES: LegendaryCity[] = [
  {
    id: 'champs-elysees',
    label: 'Champs-Élysées',
    city: 'Paris',
    vibe: 'Avenue culte',
    lat: 48.8698,
    lng: 2.3078,
  },
  {
    id: 'le-marais',
    label: 'Le Marais',
    city: 'Paris',
    vibe: 'Dédale néon',
    lat: 48.8575,
    lng: 2.3584,
  },
  {
    id: 'shibuya',
    label: 'Shibuya',
    city: 'Tokyo',
    vibe: 'Chaos ultra-dense',
    lat: 35.6595,
    lng: 139.7004,
  },
  {
    id: 'soho-nyc',
    label: 'Manhattan',
    city: 'New York',
    vibe: 'Grille parfaite',
    lat: 40.7233,
    lng: -74.003,
  },
  {
    id: 'presquile-lyon',
    label: "Presqu'île",
    city: 'Lyon',
    vibe: 'Rues historiques',
    lat: 45.764,
    lng: 4.8357,
  },
  {
    id: 'soho-london',
    label: 'Soho',
    city: 'Londres',
    vibe: 'Virages nerveux',
    lat: 51.5136,
    lng: -0.1365,
  },
];
