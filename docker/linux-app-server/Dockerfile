# 내부망 Linux 서버 이전 전, 로컬 소스를 그대로 복사해서 Linux에서 실제로 뜨는지 테스트하는 컨테이너.
# instantclient_19_25(Windows용 oci.dll 등)는 .dockerignore로 빼고, Linux용으로 새로 깐다.
FROM node:24-bookworm

RUN apt-get update \
 && apt-get install -y --no-install-recommends libaio1 unzip \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# libDir로 넘긴 폴더만으론 부족함 — Linux 동적 링커는 libclntsh.so의 의존 라이브러리(libnnz19.so 등)를
# 같은 폴더에서 자동으로 못 찾아서 LD_LIBRARY_PATH로 명시해줘야 함 (Windows DLL 탐색과 다른 점).
ENV LD_LIBRARY_PATH=/app/instantclient_19_25

COPY docker/linux-app-server/instantclient-linux.zip /tmp/instantclient-linux.zip
RUN unzip /tmp/instantclient-linux.zip -d /app \
 && mv /app/instantclient_19_25* /app/instantclient_19_25 2>/dev/null || true \
 && rm /tmp/instantclient-linux.zip

COPY . .

# esbuild(tsx 의존) 등 플랫폼별 네이티브 바이너리는 Windows에서 복사해온 node_modules에 없어서
# Linux용을 받아 보충한다 (oracledb는 모든 플랫폼 바이너리를 자체 패키지에 다 갖고 있어서 안 건드려도 됨).
RUN npm install

EXPOSE 3000
CMD ["npx", "tsx", "server.ts"]
