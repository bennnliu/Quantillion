// Used by "npm run synth" when apps/api has not been built. It must never be deployed.
export const handler = async () => ({ statusCode: 503, body: 'placeholder' });
