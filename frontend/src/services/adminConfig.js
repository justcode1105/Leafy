const DEFAULT_SLIDES = [
  {
    id: 'zumbani',
    name: 'Zumbani',
    image: 'https://www.bio-innovation.org/storage/2022/05/Zumbani_Species_03.jpg',
    use: 'Leaves used for cough and flu relief.'
  },
  {
    id: 'baobab',
    name: 'Baobab',
    image: 'https://images.unsplash.com/photo-1558694440-03ade9215d7b?w=500&auto=format&fit=crop&q=60&ixlib=rb-4.1.0&ixid=M3wxMjA3fDB8MHxzZWFyY2h8M3x8YmFvYmFifGVufDB8fDB8fHww',
    use: 'Fruit and leaves are used as an immune tonic.'
  },
  {
    id: 'african-potato',
    name: 'African Potato',
    image: 'https://images.pexels.com/photos/7456548/pexels-photo-7456548.jpeg',
    use: 'Tubers used for inflammation and recovery.'
  }
];

const DEFAULT_AVATARS = [
  { id: 'felix', name: 'Felix', image: '/avatars/felix.svg' },
  { id: 'luna', name: 'Luna', image: '/avatars/luna.svg' },
  { id: 'max', name: 'Max', image: '/avatars/max.svg' },
  { id: 'zoe', name: 'Zoe', image: '/avatars/zoe.svg' },
  { id: 'milo', name: 'Milo', image: '/avatars/milo.svg' },
  { id: 'ivy', name: 'Ivy', image: '/avatars/ivy.svg' },
  { id: 'leo', name: 'Leo', image: '/avatars/leo.svg' },
  { id: 'methembe', name: 'Methembe', image: '/avatars/methembe.svg' },
  { id: 'anele', name: 'Anele', image: '/avatars/anele.svg' },
  { id: 'gladson', name: 'Gladson', image: '/avatars/gladson.svg' },
  { id: 'nova', name: 'Nova', image: '/avatars/nova.svg' }
];

export const DEFAULT_ADMIN_PASSWORD = 'vF3GAGOwexwQDmUqogD4wWfxEvFcZuKw';
export const ADMIN_PASSWORD_KEY = 'leafy_admin_password_v2';

export const DEFAULT_ADMIN_CONFIG = {
  appName: 'Leafy',
  appDescription: 'Smart plant guidance for everyday growing.',
  maintenanceMessage: 'Some features may be temporarily unavailable while Leafy is being updated.',
  maintenanceUntil: '',
  defaultTheme: 'light',
  defaultLanguage: 'en',
  maintenanceMode: false,
  slides: DEFAULT_SLIDES,
  avatars: DEFAULT_AVATARS
};

const cloneDefaultConfig = () => ({
  appName: DEFAULT_ADMIN_CONFIG.appName,
  appDescription: DEFAULT_ADMIN_CONFIG.appDescription,
  maintenanceMessage: DEFAULT_ADMIN_CONFIG.maintenanceMessage,
  maintenanceUntil: DEFAULT_ADMIN_CONFIG.maintenanceUntil,
  defaultTheme: DEFAULT_ADMIN_CONFIG.defaultTheme,
  defaultLanguage: DEFAULT_ADMIN_CONFIG.defaultLanguage,
  maintenanceMode: DEFAULT_ADMIN_CONFIG.maintenanceMode,
  slides: DEFAULT_ADMIN_CONFIG.slides.map((slide) => ({ ...slide })),
  avatars: DEFAULT_ADMIN_CONFIG.avatars.map((avatar) => ({ ...avatar }))
});

let currentAdminConfig = cloneDefaultConfig();

const normalizeAvatarEntry = (avatar, fallbackId = 'felix') => {
  if (typeof avatar === 'string') {
    const value = avatar.trim();
    return {
      id: value || fallbackId,
      name: value ? value.charAt(0).toUpperCase() + value.slice(1) : 'Felix',
      image: value.startsWith('http') || value.startsWith('data:') ? value : `/avatars/${value || fallbackId}.svg`
    };
  }

  if (!avatar || typeof avatar !== 'object') {
    return { id: fallbackId, name: 'Felix', image: `/avatars/${fallbackId}.svg` };
  }

  const id = avatar.id || avatar.name || fallbackId;
  return {
    id: String(id),
    name: avatar.name || String(id),
    image: avatar.image || `/avatars/${String(id)}.svg`
  };
};

const normalizeSlides = (slides = DEFAULT_SLIDES) => {
  if (!Array.isArray(slides) || slides.length === 0) {
    return DEFAULT_SLIDES.map((slide) => ({ ...slide }));
  }

  return slides.map((slide, index) => ({
    id: slide?.id || `slide-${index + 1}`,
    name: slide?.name || `Slide ${index + 1}`,
    image: slide?.image || DEFAULT_SLIDES[index % DEFAULT_SLIDES.length].image,
    use: slide?.use || 'Plant highlight information'
  }));
};

export const normalizeAdminConfig = (config) => {
  const safeConfig = config && typeof config === 'object' ? config : {};
  const normalTheme = safeConfig.defaultTheme === 'dark' ? 'dark' : 'light';
  const normalLanguage = ['en', 'zu', 'xh', 'sn', 'fr', 'es'].includes(safeConfig.defaultLanguage)
    ? safeConfig.defaultLanguage
    : 'en';

  return {
    appName: safeConfig.appName || DEFAULT_ADMIN_CONFIG.appName,
    appDescription: safeConfig.appDescription || DEFAULT_ADMIN_CONFIG.appDescription,
    maintenanceMessage: safeConfig.maintenanceMessage || DEFAULT_ADMIN_CONFIG.maintenanceMessage,
    maintenanceUntil: typeof safeConfig.maintenanceUntil === 'string' ? safeConfig.maintenanceUntil : '',
    defaultTheme: normalTheme,
    defaultLanguage: normalLanguage,
    maintenanceMode: Boolean(safeConfig.maintenanceMode),
    slides: normalizeSlides(safeConfig.slides),
    avatars: Array.isArray(safeConfig.avatars) && safeConfig.avatars.length
      ? safeConfig.avatars.map((avatar, index) => normalizeAvatarEntry(avatar, `avatar-${index + 1}`))
      : DEFAULT_ADMIN_CONFIG.avatars.map((avatar) => ({ ...avatar }))
  };
};

export const getAdminPassword = () => {
  try {
    return localStorage.getItem(ADMIN_PASSWORD_KEY) || DEFAULT_ADMIN_PASSWORD;
  } catch (error) {
    return DEFAULT_ADMIN_PASSWORD;
  }
};

export const setAdminPassword = (value) => {
  const safeValue = String(value || '').trim();
  const nextPassword = safeValue || DEFAULT_ADMIN_PASSWORD;
  try {
    localStorage.setItem(ADMIN_PASSWORD_KEY, nextPassword);
  } catch (error) {
    console.warn('Could not save admin password:', error);
  }
  return nextPassword;
};

export const isAdminPasswordValid = (value) => String(value || '').trim() === getAdminPassword();

export const getAdminConfig = () => {
  return normalizeAdminConfig(currentAdminConfig);
};

export const saveAdminConfig = (config) => {
  const normalized = normalizeAdminConfig(config);
  currentAdminConfig = normalized;
  return normalized;
};

export const resetAdminConfig = () => {
  const defaultConfig = cloneDefaultConfig();
  currentAdminConfig = defaultConfig;
  return defaultConfig;
};

export const buildAvatarUrl = (avatarSeed, configOverride = null) => {
  const config = configOverride || getAdminConfig();
  const avatar = typeof avatarSeed === 'object' ? avatarSeed : config.avatars.find((candidate) => {
    const id = candidate.id || candidate.name;
    return id === avatarSeed || candidate.name === avatarSeed;
  });

  if (typeof avatarSeed === 'string' && (avatarSeed.startsWith('http') || avatarSeed.startsWith('data:'))) {
    return avatarSeed;
  }

  const selectedAvatar = avatar || normalizeAvatarEntry(avatarSeed || 'felix', 'felix');
  return selectedAvatar.image || `/avatars/${String(avatarSeed || 'felix')}.svg`;
};

export const exportAdminConfig = () => {
  const payload = JSON.stringify(getAdminConfig(), null, 2);
  const blob = new Blob([payload], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'leafy-admin-config.json';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return payload;
};

export const importAdminConfigFromFile = async (file) => {
  if (!file || !file.name) {
    throw new Error('No file selected.');
  }

  const text = await file.text();
  const parsed = JSON.parse(text);
  const normalized = normalizeAdminConfig(parsed);
  return normalized;
};
