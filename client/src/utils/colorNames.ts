const COLOR_NAMES: Record<string, string> = {
  // Avatars and assigned colors
  '#FF4D6D': 'Coral',
  '#FF9F1C': 'Naranja',
  '#2EC4B6': 'Turquesa',
  '#3A86FF': 'Azul',
  '#8338EC': 'Morado',
  '#06D6A0': 'Verde menta',
  // Drawing palette
  '#111827': 'Negro',
  '#FFFFFF': 'Blanco',
  '#9CA3AF': 'Gris',
  '#7C2D12': 'Marrón',
  '#EF4444': 'Rojo',
  '#F97316': 'Naranja',
  '#FACC15': 'Amarillo',
  '#22C55E': 'Verde',
  '#14B8A6': 'Verde azulado',
  '#06B6D4': 'Cian',
  '#3B82F6': 'Azul',
  '#6366F1': 'Índigo',
  '#A855F7': 'Violeta',
  '#EC4899': 'Rosa',
  '#FDBA74': 'Melocotón',
  '#A3E635': 'Lima',
};

/** Spoken name of a color, for screen readers and tooltips. */
export function colorName(hex: string): string {
  return COLOR_NAMES[hex.toUpperCase()] ?? hex;
}
