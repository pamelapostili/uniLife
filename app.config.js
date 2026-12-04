module.exports = ({ config }) => ({
  ...config,
  experiments: {
    ...config.experiments,
    // Netlify publica en la raíz. Para GitHub Pages define EXPO_PUBLIC_BASE_URL=/uniLife-aparte.
    baseUrl: process.env.EXPO_PUBLIC_BASE_URL ?? "",
  },
});
