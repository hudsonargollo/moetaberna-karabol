FROM node:20-slim AS build
WORKDIR /workspace
COPY package.json ./
COPY packages/shared ./packages/shared
COPY apps/mobile ./apps/mobile
RUN npm install --workspace=apps/mobile --workspace=packages/shared
RUN npm run build --workspace=packages/shared
WORKDIR /workspace/apps/mobile
RUN npx expo export -p web

FROM nginx:1.27-alpine
COPY apps/venue-panel/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /workspace/apps/mobile/dist /usr/share/nginx/html
