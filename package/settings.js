const DEFAULT_SETTINGS = {
  time: 5,
  volume: 5,
  list: true,
};

function normalizeSettingNumber(value, fallback, maximum = Infinity) {
  if (value === '' || value == null) return fallback;
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return fallback;
  return Math.min(maximum, Math.max(1, number));
}
