# Respuesta automática de WhatsApp con WAHA Plus

Cuando alguien le escribe **"Intelite"** (sin importar mayúsculas ni acentos) a un número conectado, el bot contesta:

```
Es un gusto estar a tus órdenes 🙌

📦 Catálogo:
https://catalogo-intelite.vercel.app/

🌐 El Medio de Medios:
https://www.elmediodemedios.com/
```

Solo contesta en chats privados. No contesta en grupos, canales ni estados, ni a mensajes enviados desde el mismo número.

## Cómo funciona

```
Cliente ──"Intelite"──▶ WhatsApp de Rodolfo (sesión "rsm" en WAHA)
                                   │ webhook firmado (HMAC-SHA512)
                                   ▼
            https://catalogo-intelite.vercel.app/api/waha/webhook
                                   │ POST /api/sendText (X-Api-Key)
                                   ▼
                 WAHA ──respuesta──▶ Cliente
```

Cada número de WhatsApp es una **sesión** de WAHA. El bot contesta por la misma sesión que recibió el mensaje, así que agregar otro número (por ejemplo, Sylvi) solo requiere crear otra sesión con el mismo webhook. No hay que cambiar código.

Código: [`lib/waha.ts`](../lib/waha.ts) y [`app/api/waha/webhook/route.ts`](../app/api/waha/webhook/route.ts).

## Checklist: activar la línea del Lic. Rodolfo

La sesión `rsm` del WAHA de la empresa (`http://216.250.252.51:3000`) está **vinculada a la línea "RSM Intelite", +52 56 3160 5861**. Esa es la línea a la que mandan los botones de contacto de Rodolfo en la landing; el número personal 55 5107 5025 ya no se usa. El webhook de la sesión apunta a producción con firma HMAC. Faltan estos pasos:

1. **Vercel** (proyecto `intelite`, dominio `catalogo-intelite.vercel.app`: *Settings → Environment Variables*, en Production): agrega `WAHA_URL`, `WAHA_API_KEY` y `WAHA_WEBHOOK_SECRET` con los mismos valores que `.env.local`, y `WAHA_SESSIONS=rsm`.
2. **Deploy:** haz push a `main` (Vercel despliega solo) o un Redeploy si el código ya está arriba.
3. **Vincular** (ya hecho; repetir solo si la sesión se desvincula): con el cel de la línea RSM Intelite enfrente, corre `./scripts/waha-link.sh rsm`. Se abre el QR y se escanea en *WhatsApp → Ajustes → Dispositivos vinculados → Vincular un dispositivo*. El script avisa cuando queda `WORKING`.
4. **Probar:** desde otro cel, mándale "Intelite" a la línea RSM Intelite, +52 56 3160 5861. En Vercel → Logs debe salir `[waha] replied via "rsm"`.
5. **Recomendado:** desvincular la instancia vieja de Green API (*Dispositivos vinculados*) del cel donde estaba, si todavía aparece.

> **Sobre los botones:** WhatsApp bloquea los botones interactivos para APIs no oficiales y WAHA los marca como *deprecated* en todas sus versiones, incluida Plus. Por eso la respuesta es texto con links; WhatsApp muestra la vista previa del primero.

> **Seguridad:** el WAHA se expone por `http://` con IP directa. Vercel le manda la API key sin cifrar. Conviene ponerle un dominio con HTTPS (Caddy o Nginx con Let's Encrypt) y cambiar `WAHA_URL`.

## 1. Variables de entorno

Configúralas en Vercel (proyecto **intelite**, dominio `catalogo-intelite.vercel.app`: *Settings → Environment Variables*) y en `.env.local` para desarrollo:

| Variable | Qué es |
|---|---|
| `WAHA_URL` | URL del servidor WAHA, sin `/` al final. Vercel debe poder llegar a ella (HTTPS público). |
| `WAHA_API_KEY` | API key del servidor WAHA (la variable `WAHA_API_KEY` del servidor). |
| `WAHA_WEBHOOK_SECRET` | Secreto para firmar los webhooks. Genéralo con `openssl rand -hex 32`. Tiene que ser **igual** al `hmac.key` de cada sesión. |
| `WAHA_SESSIONS` | Opcional. Sesiones que pueden contestar, separadas por comas (ej. `rsm,gdn`). Si se deja vacía, contesta cualquier sesión que mande webhooks aquí. |

Después de cambiar variables en Vercel, haz un **Redeploy** para que tomen efecto.

## 2. Crear la sesión y vincular el celular

### Opción A: dashboard de WAHA (lo más fácil)

1. Entra al dashboard (`<WAHA_URL>/dashboard`) y conecta el servidor con su API key.
2. **Sessions → Start New**. Nombre: `rsm` para Rodolfo (o `gdn` para pruebas con el cel de Gilberto).
3. En **Configuration → Webhooks → Add**:
   - **URL:** `https://catalogo-intelite.vercel.app/api/waha/webhook`
   - **Events:** solo `message`
   - **HMAC key:** el mismo valor de `WAHA_WEBHOOK_SECRET`
   - **Retries:** `constant`, 2 segundos, 3 intentos (sugerido)
4. Guarda y arranca la sesión. Cuando esté en `SCAN_QR_CODE`, abre el QR.
5. En el celular: **WhatsApp → Ajustes → Dispositivos vinculados → Vincular un dispositivo** y escanea el QR. Cada QR dura unos 20–60 segundos; si caduca, el dashboard muestra otro.
6. La sesión debe pasar a `WORKING`.

### Opción B: con la API (curl)

```bash
export WAHA_URL="https://tu-waha"          # sin / final
export WAHA_API_KEY="..."                   # no la pegues en chats
export WAHA_WEBHOOK_SECRET="..."            # el mismo que en Vercel
```

Crear la sesión con el webhook:

```bash
curl -X POST "$WAHA_URL/api/sessions" \
  -H "X-Api-Key: $WAHA_API_KEY" -H "Content-Type: application/json" \
  -d '{
    "name": "rsm",
    "config": {
      "webhooks": [{
        "url": "https://catalogo-intelite.vercel.app/api/waha/webhook",
        "events": ["message"],
        "hmac": { "key": "'"$WAHA_WEBHOOK_SECRET"'" },
        "retries": { "policy": "constant", "delaySeconds": 2, "attempts": 3 }
      }]
    }
  }'
```

Si la sesión ya existe, manda el mismo `config` con `PUT "$WAHA_URL/api/sessions/rsm"`. Algunas versiones usan `POST` en esa ruta; revisa `<WAHA_URL>/swagger`.

Ver el estado y descargar el QR:

```bash
curl -s "$WAHA_URL/api/sessions/rsm" -H "X-Api-Key: $WAHA_API_KEY"
curl -s "$WAHA_URL/api/rsm/auth/qr" -H "X-Api-Key: $WAHA_API_KEY" -o qr.png && open qr.png
```

## 3. Probar

1. Desde **otro** celular, mándale "Intelite" al número vinculado. Debe llegar la respuesta en unos segundos.
2. Si no llega, revisa:
   - **WAHA:** que la sesión esté en `WORKING` y que el webhook salga (dashboard → sesión → eventos/logs).
   - **Vercel:** en *Logs* de la función `/api/waha/webhook` busca:
     - `401 unauthorized` → `WAHA_WEBHOOK_SECRET` no coincide con el `hmac.key` de la sesión.
     - `500 not configured` → faltan variables en Vercel o no se hizo Redeploy.
     - `[waha] reply ... failed` → Vercel no llega a `WAHA_URL`, o la API key es incorrecta.
     - `not in WAHA_SESSIONS` → agrega la sesión a `WAHA_SESSIONS` o deja la variable vacía.

Para saber el chatId de un número (útil para pruebas):

```bash
curl -s "$WAHA_URL/api/contacts/check-exists?phone=525545641120&session=rsm" -H "X-Api-Key: $WAHA_API_KEY"
```

## Desarrollo local

```bash
bun install
bun run dev      # http://localhost:3000
```

Para que el WAHA real le mande webhooks a tu máquina, expón el puerto con un túnel temporal y usa esa URL en el webhook de una sesión de prueba (no en la de producción):

```bash
brew install cloudflared
cloudflared tunnel --url http://localhost:3000
# → https://<algo>.trycloudflare.com/api/waha/webhook
```

Para probar sin WhatsApp, puedes simular un webhook firmado:

```bash
BODY='{"event":"message","session":"gdn","payload":{"from":"5215545641120@c.us","fromMe":false,"body":"Intelite"}}'
SIG=$(printf '%s' "$BODY" | openssl dgst -sha512 -hmac "$WAHA_WEBHOOK_SECRET" -hex | awk '{print $2}')
curl -X POST http://localhost:3000/api/waha/webhook \
  -H "Content-Type: application/json" -H "X-Webhook-Hmac: $SIG" -H "X-Webhook-Hmac-Algorithm: sha512" \
  --data-binary "$BODY"
```

Con `WAHA_URL` apuntando al servidor real, esto le manda la respuesta de verdad a ese chatId por la sesión `gdn`.
