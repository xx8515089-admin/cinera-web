import { appendAttribution, attributionHeaders } from "./attribution";
import { supportedLanguage } from "./language";
import { tokenFrom } from "./sessionToken";
import { API_BASE, decodeResponse } from "./transport";

type Identity = { type: "google" | "facebook"; accountId: string; email?: string; nickname: string; profile?: string };
type Context = { language?: string; channelId?: string; prepareId?: string; click_id?: string; pixel_id?: string };
const reply = (body: object, status: number) => Response.json(body, {status, headers: {"Cache-Control":"no-store"}});

export async function registerSocialAccount(identity: Identity, context: Context) {
  const language = supportedLanguage(context.language);
  const channelId = typeof context.channelId === "string" ? context.channelId.trim().slice(0,128) : "";
  try {
    const url = new URL("user/register", API_BASE);
    url.searchParams.set("language", language);
    const attribution = {
      channelId,
      click_id: typeof context.click_id === "string" ? context.click_id : null,
      pixel_id: typeof context.pixel_id === "string" ? context.pixel_id : null,
    };
    const response = await fetch(appendAttribution(url, attribution), {
      method:"POST", redirect:"error", cache:"no-store", signal:AbortSignal.timeout(15000),
      headers:{"Content-Type":"application/json","X-Package-Name":"com.cinera",...attributionHeaders(attribution),device:"web",language},
      body:JSON.stringify({...identity, ...attribution,
        ...(typeof context.prepareId === "string" && context.prepareId ? {prepareId:context.prepareId} : {})}),
    });
    const result = await decodeResponse(await response.text());
    if (!response.ok || ![0,200].includes(Number(result?.code ?? response.status)))
      return reply({message:"Cinera could not sign in this account. Please try again."}, 502);
    const data = await decodeResponse(result?.data ?? result);
    const token = tokenFrom(data);
    if (token) return reply({token, channelId:data?.info?.channelId ?? data?.channelId}, 200);
  } catch { /* The upstream API can be temporarily unavailable. */ }
  return reply({message:"Cinera sign-in was not confirmed. Please try again."}, 502);
}
