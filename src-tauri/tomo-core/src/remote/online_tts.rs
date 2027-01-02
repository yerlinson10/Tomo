use crate::error::{AppError, AppResult};
use crate::models::{AppPaths, ChapterAudioInfo, ChapterAudioProgressEvent, OnlineTtsVoice};
use futures_util::{SinkExt, StreamExt};
use std::path::PathBuf;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::io::AsyncWriteExt;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_tungstenite::tungstenite::Message;

const BASE_WSS_URL: &str =
    "wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1";
const TRUSTED_CLIENT_TOKEN: &str = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
const CHROMIUM_MAJOR_VERSION: &str = "143";
const SEC_MS_GEC_VERSION: &str = "2-143.0.3650.75";
const WIN_EPOCH: f64 = 11_644_473_600.0;

struct OnlineVoiceEntry {
    id: &'static str,
    label: &'static str,
    language: &'static str,
    gender: &'static str,
    region: &'static str,
}

const ONLINE_VOICE_CATALOG: &[OnlineVoiceEntry] = &[
    OnlineVoiceEntry {
        id: "es-MX-DaliaNeural",
        label: "Español (México) · Dalia Neural",
        language: "es-MX",
        gender: "Femenina",
        region: "México",
    },
    OnlineVoiceEntry {
        id: "es-MX-JorgeNeural",
        label: "Español (México) · Jorge Neural",
        language: "es-MX",
        gender: "Masculina",
        region: "México",
    },
    OnlineVoiceEntry {
        id: "es-ES-ElviraNeural",
        label: "Español (España) · Elvira Neural",
        language: "es-ES",
        gender: "Femenina",
        region: "España",
    },
    OnlineVoiceEntry {
        id: "es-ES-AlvaroNeural",
        label: "Español (España) · Álvaro Neural",
        language: "es-ES",
        gender: "Masculina",
        region: "España",
    },
    OnlineVoiceEntry {
        id: "es-CO-SalomeNeural",
        label: "Español (Colombia) · Salomé Neural",
        language: "es-CO",
        gender: "Femenina",
        region: "Colombia",
    },
    OnlineVoiceEntry {
        id: "es-CO-GonzaloNeural",
        label: "Español (Colombia) · Gonzalo Neural",
        language: "es-CO",
        gender: "Masculina",
        region: "Colombia",
    },
    OnlineVoiceEntry {
        id: "es-AR-ElenaNeural",
        label: "Español (Argentina) · Elena Neural",
        language: "es-AR",
        gender: "Femenina",
        region: "Argentina",
    },
    OnlineVoiceEntry {
        id: "es-AR-TomasNeural",
        label: "Español (Argentina) · Tomás Neural",
        language: "es-AR",
        gender: "Masculina",
        region: "Argentina",
    },
    OnlineVoiceEntry {
        id: "es-CL-CatalinaNeural",
        label: "Español (Chile) · Catalina Neural",
        language: "es-CL",
        gender: "Femenina",
        region: "Chile",
    },
    OnlineVoiceEntry {
        id: "es-PE-CamilaNeural",
        label: "Español (Perú) · Camila Neural",
        language: "es-PE",
        gender: "Femenina",
        region: "Perú",
    },
    OnlineVoiceEntry {
        id: "es-US-PalomaNeural",
        label: "Español (EE. UU.) · Paloma Neural",
        language: "es-US",
        gender: "Femenina",
        region: "EE. UU.",
    },
    OnlineVoiceEntry {
        id: "es-US-AlonsoNeural",
        label: "Español (EE. UU.) · Alonso Neural",
        language: "es-US",
        gender: "Masculina",
        region: "EE. UU.",
    },
    OnlineVoiceEntry {
        id: "en-US-AriaNeural",
        label: "Inglés (EE. UU.) · Aria Neural",
        language: "en-US",
        gender: "Femenina",
        region: "EE. UU.",
    },
    OnlineVoiceEntry {
        id: "en-US-GuyNeural",
        label: "Inglés (EE. UU.) · Guy Neural",
        language: "en-US",
        gender: "Masculina",
        region: "EE. UU.",
    },
    OnlineVoiceEntry {
        id: "en-GB-SoniaNeural",
        label: "Inglés (Reino Unido) · Sonia Neural",
        language: "en-GB",
        gender: "Femenina",
        region: "Reino Unido",
    },
];

pub fn list_online_voices() -> Vec<OnlineTtsVoice> {
    ONLINE_VOICE_CATALOG
        .iter()
        .map(|v| OnlineTtsVoice {
            id: v.id.to_string(),
            label: v.label.to_string(),
            language: v.language.to_string(),
            gender: v.gender.to_string(),
            region: v.region.to_string(),
        })
        .collect()
}

// --- Edge TTS Sec-MS-GEC v2 DRM token (port of edge-tts drm.py) ---

const SHA256_INITIAL: [u32; 8] = [
    0x6A09_E667,
    0xBB67_AE85,
    0x3C6E_F372,
    0xA54F_F53A,
    0x510E_527F,
    0x9B05_688C,
    0x1F83_D9AB,
    0x5BE0_CD19,
];

const SHA256_STATE: [u32; 8] = [
    0xFD9F_BEA2,
    0x9124_3CE7,
    0xBE49_9094,
    0xCD2E_1E0A,
    0x6C00_6F49,
    0x04BD_35AB,
    0xFEB0_A7E4,
    0x03EF_FBD2,
];

const SHA256_SCHEDULE: [u32; 14] = [
    0xEB24_BF9E,
    0x1558_691F,
    0xA0C0_9EE2,
    0x0CFA_32BA,
    0xA622_EE8C,
    0xD1DD_9491,
    0xC0DD_25A0,
    0xF9E7_0AB6,
    0xF0C3_1573,
    0x7058_CE4E,
    0x7188_E606,
    0x00E5_AB33,
    0xD258_B060,
    0x7276_6564,
];

const SHA256_ROUND_CONSTANTS: [u32; 64] = [
    0x428A_2F98, 0x7137_4491, 0xB5C0_FBCF, 0xE9B5_DBA5, 0x3956_C25B, 0x59F1_11F1, 0x923F_82A4,
    0xAB1C_5ED5, 0xD807_AA98, 0x1283_5B01, 0x2431_85BE, 0x550C_7DC3, 0x72BE_5D74, 0x80DE_B1FE,
    0x9BDC_06A7, 0xC19B_F174, 0xE49B_69C1, 0xEFBE_4786, 0x0FC1_9DC6, 0x240C_A1CC, 0x2DE9_2C6F,
    0x4A74_84AA, 0x5CB0_A9DC, 0x76F9_88DA, 0x983E_5152, 0xA831_C66D, 0xB003_27C8, 0xBF59_7FC7,
    0xC6E0_0BF3, 0xD5A7_9147, 0x06CA_6351, 0x1429_2967, 0x27B7_0A85, 0x2E1B_2138, 0x4D2C_6DFC,
    0x5338_0D13, 0x650A_7354, 0x766A_0ABB, 0x81C2_C92E, 0x9272_2C85, 0xA2BF_E8A1, 0xA81A_664B,
    0xC24B_8B70, 0xC76C_51A3, 0xD192_E819, 0xD699_0624, 0xF40E_3585, 0x106A_A070, 0x19A4_C116,
    0x1E37_6C08, 0x2748_774C, 0x34B0_BCB5, 0x391C_0CB3, 0x4ED8_AA4A, 0x5B9C_CA4F, 0x682E_6FF3,
    0x748F_82EE, 0x78A5_636F, 0x84C8_7814, 0x8CC7_0208, 0x90BE_FFFA, 0xA450_6CEB, 0xBEF9_A3F7,
    0xC671_78F2,
];

const SHA256_ADJUSTMENT: u32 = 0xC9DC_06A7;
const SHA256_SIGMA0_ADJUSTMENT: u32 = 0x059C_0B80;
const SHA256_SIGMA1_ADJUSTMENT: u32 = 0x000B_92C0;

const CS64_COEFFICIENTS: [(u32, u32); 14] = [
    (0xE82E_91B1, 0xB327_00D0),
    (0x44DE_24C6, 0x88DF_F51D),
    (0x3BEB_65BC, 0x2951_4038),
    (0xC89C_5933, 0xB328_CBDF),
    (0x8D1E_C211, 0xD405_B4D5),
    (0x314E_F5D5, 0x26E5_5F3C),
    (0xE924_91B1, 0x6078_01C6),
    (0xF0A5_B9D5, 0x82B2_C1FB),
    (0x0606_4CF3, 0xFA51_A3DA),
    (0xDA79_FA60, 0x207C_C464),
    (0xBED2_0560, 0x3C3C_74F3),
    (0x89F9_C9F8, 0xD2D1_4B61),
    (0x35FA_38C6, 0xBB04_A2C1),
    (0xCB49_E3C6, 0xC562_6167),
];

const CS64_FACTOR: u32 = 0x8289_3933;
const CS64_ADJUSTMENT0: u32 = 0xF2F9_0B1A;
const CS64_ADJUSTMENT1: u32 = 0x0B1A_0000;

#[inline]
fn rol16(v: u32) -> u32 {
    v.rotate_left(16)
}

#[inline]
fn sigma0(v: u32) -> u32 {
    v.rotate_right(7) ^ v.rotate_right(18) ^ (v >> 3)
}

#[inline]
fn sigma1(v: u32) -> u32 {
    v.rotate_right(17) ^ v.rotate_right(19) ^ (v >> 10)
}

fn expand_sha256_schedule(words: &mut Vec<u32>, first_word: usize) {
    for i in first_word..64 {
        let s1 = sigma1(words[i - 2]);
        let s0 = sigma0(words[i - 15]);
        let w = s1
            .wrapping_add(words[i - 7])
            .wrapping_add(s0)
            .wrapping_add(words[i - 16]);
        words.push(w);
    }
}

fn sha256_rounds(state: [u32; 8], words: &[u32], first_round: usize) -> [u32; 8] {
    let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut h] = state;
    let use_block_adj = first_round == 14;
    for i in first_round..64 {
        let k = if use_block_adj && i == 14 {
            SHA256_ADJUSTMENT
        } else {
            SHA256_ROUND_CONSTANTS[i]
        };
        let big_s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
        let ch = g ^ (e & (f ^ g));
        let t1 = h
            .wrapping_add(big_s1)
            .wrapping_add(ch)
            .wrapping_add(k)
            .wrapping_add(words[i]);
        let big_s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
        let maj = (a & b) | (c & (a | b));
        let t2 = big_s0.wrapping_add(maj);

        h = g;
        g = f;
        f = e;
        e = d.wrapping_add(t1);
        d = c;
        c = b;
        b = a;
        a = t1.wrapping_add(t2);
    }
    [a, b, c, d, e, f, g, h]
}

fn sha256_init_state(prefix7: &[u8]) -> [u32; 8] {
    let mut words = Vec::with_capacity(64);
    words.resize(14, 0u32);
    let w14 = ((prefix7[0] as u32) << 16) | ((prefix7[1] as u32) << 8) | (prefix7[2] as u32);
    let w15 = u32::from_be_bytes([prefix7[3], prefix7[4], prefix7[5], prefix7[6]]);
    words.push(w14);
    words.push(w15);

    for index in 16..30 {
        let mut val = SHA256_SCHEDULE[index - 16];
        if index - 2 >= 14 {
            let s1 = sigma1(words[index - 2]);
            val = val.wrapping_add(if index == 16 {
                s1 ^ SHA256_SIGMA1_ADJUSTMENT
            } else {
                s1
            });
        }
        if index - 7 >= 14 {
            val = val.wrapping_add(words[index - 7]);
        }
        if index - 15 >= 14 {
            let s0 = sigma0(words[index - 15]);
            val = val.wrapping_add(if index == 29 {
                s0 ^ SHA256_SIGMA0_ADJUSTMENT
            } else {
                s0
            });
        }
        words.push(val);
    }

    let w30 = sigma1(words[28])
        .wrapping_add(words[23])
        .wrapping_add(sigma0(words[15]))
        .wrapping_add(words[14])
        .wrapping_add(SHA256_ADJUSTMENT)
        .wrapping_sub(SHA256_ROUND_CONSTANTS[14]);
    words.push(w30);

    expand_sha256_schedule(&mut words, 31);
    let working = sha256_rounds(SHA256_STATE, &words, 14);
    let mut out = [0u32; 8];
    for i in 0..8 {
        out[i] = SHA256_INITIAL[i].wrapping_add(working[i]);
    }
    out
}

fn token_sha256_digest(data: &[u8]) -> [u8; 32] {
    let length = 57 + data.len();
    let mut padded = Vec::with_capacity(data.len() + 72);
    padded.extend_from_slice(&data[7..]);
    padded.push(0x80);
    let pad_zeros = (55usize.wrapping_sub(length)) % 64;
    padded.resize(padded.len() + pad_zeros, 0);
    padded.extend_from_slice(&((length as u64) * 8).to_be_bytes());

    let mut state = sha256_init_state(&data[..7]);
    for chunk in padded.chunks_exact(64) {
        let mut words = Vec::with_capacity(64);
        for w in chunk.chunks_exact(4) {
            words.push(u32::from_be_bytes([w[0], w[1], w[2], w[3]]));
        }
        expand_sha256_schedule(&mut words, 16);
        let working = sha256_rounds(state, &words, 0);
        for i in 0..8 {
            state[i] = state[i].wrapping_add(working[i]);
        }
    }

    let mut out = [0u8; 32];
    for (i, w) in state.iter().enumerate() {
        out[i * 4..i * 4 + 4].copy_from_slice(&w.to_be_bytes());
    }
    out
}

fn words_le4_even(data: &[u8]) -> Vec<u32> {
    let pad = (4 - (data.len() % 4)) % 4;
    let mut buf = Vec::with_capacity(data.len() + pad);
    buf.extend_from_slice(data);
    buf.resize(buf.len() + pad, 0);
    let mut words: Vec<u32> = buf
        .chunks_exact(4)
        .map(|c| u32::from_le_bytes([c[0], c[1], c[2], c[3]]))
        .collect();
    if words.len() % 2 == 1 {
        words.push(0);
    }
    words
}

fn cs64_digest(data: &[u8], digest: &[u8; 32]) -> (u32, u32) {
    let key_a = u32::from_le_bytes([digest[0], digest[1], digest[2], digest[3]]) | 1;
    let key_b = u32::from_le_bytes([digest[4], digest[5], digest[6], digest[7]]) | 1;
    let factors = [
        key_a.wrapping_mul(CS64_FACTOR),
        key_b.wrapping_mul(CS64_FACTOR),
    ];

    let mut terms: Vec<u32> = CS64_COEFFICIENTS
        .iter()
        .enumerate()
        .map(|(i, &(coeff, _))| coeff.wrapping_mul(factors[i % 2]))
        .collect();
    let mut offsets: Vec<u32> = CS64_COEFFICIENTS.iter().map(|&(_, off)| off).collect();

    let mut prefixed = Vec::with_capacity(1 + data.len());
    prefixed.push(0u8);
    prefixed.extend_from_slice(data);

    for (index, word) in words_le4_even(&prefixed).into_iter().enumerate() {
        let mut term = word.wrapping_mul(if index % 2 == 0 { key_a } else { key_b });
        let mut offset =
            rol16(word).wrapping_mul(if index % 2 == 0 { 0xEF05_69FB } else { 0xC317_13DB });
        if index == 0 {
            term = term.wrapping_add(CS64_ADJUSTMENT0.wrapping_mul(factors[0]));
            offset = offset.wrapping_add(CS64_ADJUSTMENT1);
        }
        terms.push(term);
        offsets.push(offset);
    }

    let mut swap_acc: u32 = 0;
    let mut swap_last: u32 = 0;
    let mut state: u32 = 0;
    let mut acc: u32 = 0;

    for i in (0..terms.len()).step_by(2) {
        let x = terms[i];
        let y = terms[i + 1];

        let t = rol16(offsets[i].wrapping_add(x));
        let q = t.wrapping_mul(0x76F5_0F34);
        swap_acc = swap_acc.wrapping_add(rol16(q).wrapping_mul(0xC3EF_EA97).wrapping_add(q));

        let t = rol16(offsets[i + 1].wrapping_add(y));
        let q = t.wrapping_mul(0x1881_CE3C);
        swap_last = rol16(q).wrapping_mul(0x35BD_1EC9).wrapping_add(q);
        swap_acc = swap_acc.wrapping_add(swap_last);

        state = state.wrapping_mul(key_a).wrapping_add(x);
        state = rol16(state).wrapping_mul(0xCF98_B111);
        state = rol16(state).wrapping_mul(0x8708_5B9F);
        state = rol16(state).wrapping_mul(0x12CE_B96D);
        state = rol16(state).wrapping_mul(0x257E_1D83);
        acc = acc.wrapping_add(state);

        let t = state.wrapping_mul(key_b).wrapping_add(y);
        let t = rol16(t).wrapping_mul(0xA274_16F5);
        let t = rol16(t).wrapping_mul(0xD383_96FF);
        state = rol16(rol16(t).wrapping_mul(0x7C93_2B89)).wrapping_mul(0xBFA4_9F69);
        acc = acc.wrapping_add(state);
    }

    (swap_last ^ state, swap_acc ^ acc)
}

pub fn generate_sec_ms_gec_v2(unix_timestamp: f64) -> String {
    let mut ticks = unix_timestamp + WIN_EPOCH;
    ticks -= ticks % 300.0;
    ticks *= 10_000_000.0;
    let payload = format!("{:.0}{}", ticks, TRUSTED_CLIENT_TOKEN);
    let data = payload.as_bytes();
    let digest = token_sha256_digest(data);
    let (c0, c1) = cs64_digest(data, &digest);
    let mut cs_bytes = [0u8; 8];
    cs_bytes[..4].copy_from_slice(&c0.to_le_bytes());
    cs_bytes[4..].copy_from_slice(&c1.to_le_bytes());
    format!(
        "{}-{}",
        hex::encode_upper(cs_bytes),
        hex::encode_upper(digest)
    )
}

fn xml_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for ch in s.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            c if c.is_control() && c != '\n' && c != '\r' && c != '\t' => {}
            c => out.push(c),
        }
    }
    out
}

fn format_rate_percent(speed: f32) -> String {
    let safe = speed.clamp(0.5, 2.0);
    let pct = ((safe - 1.0) * 100.0).round() as i32;
    if pct >= 0 {
        format!("+{pct}%")
    } else {
        format!("{pct}%")
    }
}

pub async fn synthesize_online_tts(
    voice_id: &str,
    text: &str,
    speed: f32,
) -> AppResult<Vec<u8>> {
    let voice = ONLINE_VOICE_CATALOG
        .iter()
        .find(|v| v.id == voice_id)
        .ok_or_else(|| AppError::NotFound(format!("Voz en línea no encontrada: {voice_id}")))?;

    let cleaned: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if cleaned.is_empty() {
        return Err(AppError::InvalidInput("Texto vacío para sintetizar".to_string()));
    }

    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs_f64();
    let sec_ms_gec = generate_sec_ms_gec_v2(now);
    let connection_id = uuid::Uuid::new_v4().simple().to_string();
    let request_id = uuid::Uuid::new_v4().simple().to_string();

    let ws_url = format!(
        "{BASE_WSS_URL}?TrustedClientToken={TRUSTED_CLIENT_TOKEN}&Sec-MS-GEC={sec_ms_gec}&Sec-MS-GEC-Version={SEC_MS_GEC_VERSION}&ConnectionId={connection_id}"
    );

    let mut req = ws_url
        .into_client_request()
        .map_err(|e| AppError::Parse(format!("URL WebSocket inválida: {e}")))?;
    let headers = req.headers_mut();
    headers.insert("Pragma", HeaderValue::from_static("no-cache"));
    headers.insert("Cache-Control", HeaderValue::from_static("no-cache"));
    headers.insert(
        "Origin",
        HeaderValue::from_static("chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold"),
    );
    headers.insert(
        "User-Agent",
        HeaderValue::from_str(&format!(
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{CHROMIUM_MAJOR_VERSION}.0.0.0 Safari/537.36 Edg/{CHROMIUM_MAJOR_VERSION}.0.0.0"
        ))
        .unwrap_or_else(|_| HeaderValue::from_static("Mozilla/5.0")),
    );
    headers.insert(
        "Accept-Language",
        HeaderValue::from_static("es-ES,es;q=0.9,en;q=0.8"),
    );

    let (mut ws_stream, _) = tokio::time::timeout(
        Duration::from_secs(10),
        tokio_tungstenite::connect_async(req),
    )
    .await
    .map_err(|_| AppError::Parse("Tiempo de espera agotado conectando a voz en línea".to_string()))?
    .map_err(|e| AppError::Parse(format!("No se pudo conectar al servicio de voz en línea: {e}")))?;

    let config_msg = concat!(
        "Content-Type:application/json; charset=utf-8\r\n",
        "Path:speech.config\r\n\r\n",
        "{\"context\":{\"synthesis\":{\"audio\":{\"metadataoptions\":{\"sentenceBoundaryEnabled\":\"false\",\"wordBoundaryEnabled\":\"false\"},\"outputFormat\":\"audio-24khz-48kbitrate-mono-mp3\"}}}}\r\n"
    );
    ws_stream
        .send(Message::Text(config_msg.into()))
        .await
        .map_err(|e| AppError::Parse(format!("Error enviando configuración TTS: {e}")))?;

    let rate = format_rate_percent(speed);
    let escaped = xml_escape(&cleaned);
    let ssml_msg = format!(
        "X-RequestId:{request_id}\r\nContent-Type:application/ssml+xml\r\nPath:ssml\r\n\r\n<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='{}'><voice name='{}'><prosody pitch='+0Hz' rate='{rate}' volume='+0%'>{escaped}</prosody></voice></speak>",
        voice.language, voice.id
    );
    ws_stream
        .send(Message::Text(ssml_msg.into()))
        .await
        .map_err(|e| AppError::Parse(format!("Error enviando texto TTS: {e}")))?;

    let mut audio_bytes: Vec<u8> = Vec::new();
    let read_result = tokio::time::timeout(Duration::from_secs(18), async {
        while let Some(frame_res) = ws_stream.next().await {
            let msg = frame_res.map_err(|e| {
                AppError::Parse(format!("Error recibiendo audio de voz en línea: {e}"))
            })?;
            match msg {
                Message::Binary(bin) => {
                    if bin.len() >= 2 {
                        let header_len = u16::from_be_bytes([bin[0], bin[1]]) as usize;
                        let payload_start = 2 + header_len;
                        if payload_start < bin.len() {
                            let header = &bin[2..payload_start];
                            if header
                                .windows(10)
                                .any(|w| w == b"Path:audio")
                            {
                                audio_bytes.extend_from_slice(&bin[payload_start..]);
                            }
                        }
                    }
                }
                Message::Text(txt) => {
                    if txt.contains("Path:turn.end") {
                        break;
                    }
                }
                Message::Close(_) => break,
                _ => {}
            }
        }
        Ok::<(), AppError>(())
    })
    .await;

    let _ = ws_stream.close(None).await;

    match read_result {
        Ok(Ok(())) => {}
        Ok(Err(e)) => return Err(e),
        Err(_) => {
            return Err(AppError::Parse(
                "Tiempo de espera agotado sintetizando voz en línea".to_string(),
            ))
        }
    }

    if audio_bytes.is_empty() {
        return Err(AppError::Parse(
            "El servicio de voz en línea no devolvió audio".to_string(),
        ));
    }

    Ok(audio_bytes)
}

// --- Chapter offline MP3 generation & local cache ---

fn book_audio_dir(paths: &AppPaths, book_id: &str) -> PathBuf {
    paths.root.join("audio_cache").join(book_id)
}

fn chapter_audio_mp3_path(paths: &AppPaths, book_id: &str, chapter_index: i64) -> PathBuf {
    book_audio_dir(paths, book_id).join(format!("ch_{chapter_index}.mp3"))
}

fn chapter_audio_meta_path(paths: &AppPaths, book_id: &str, chapter_index: i64) -> PathBuf {
    book_audio_dir(paths, book_id).join(format!("ch_{chapter_index}.json"))
}

fn normalize_chapter_text_for_tts(raw: &str) -> String {
    let cleaned = raw
        .replace('\u{00AD}', "")
        .replace(['«', '»'], "\"")
        .replace(['—', '–'], ", ");

    let mut out = String::with_capacity(cleaned.len());
    for word in cleaned.split_whitespace() {
        // Skip numeric footnote markers like [1], [23]
        if word.starts_with('[')
            && word.ends_with(']')
            && word.len() > 2
            && word[1..word.len() - 1].chars().all(|c| c.is_ascii_digit())
        {
            continue;
        }
        if !out.is_empty() {
            out.push(' ');
        }
        let alpha_count = word.chars().filter(|c| c.is_alphabetic()).count();
        let all_upper = alpha_count >= 4
            && word
                .chars()
                .filter(|c| c.is_alphabetic())
                .all(|c| c.is_uppercase());
        let is_roman = alpha_count >= 2
            && word
                .chars()
                .filter(|c| c.is_alphabetic())
                .all(|c| matches!(c, 'I' | 'V' | 'X' | 'L' | 'C' | 'D' | 'M'));
        if all_upper && !is_roman {
            let mut chars = word.chars();
            if let Some(first) = chars.next() {
                out.push(first);
                for ch in chars {
                    for lc in ch.to_lowercase() {
                        out.push(lc);
                    }
                }
            }
        } else {
            out.push_str(word);
        }
    }
    out
}

fn split_text_for_chapter_audio(raw: &str, max_chars: usize) -> Vec<String> {
    let normalized = normalize_chapter_text_for_tts(raw);
    if normalized.is_empty() {
        return Vec::new();
    }
    let mut chunks: Vec<String> = Vec::new();
    let mut current = String::new();

    // Split by sentence terminators while preserving punctuation
    let mut sentence = String::new();
    let chars: Vec<char> = normalized.chars().collect();
    let mut sentences: Vec<String> = Vec::new();
    for (idx, &ch) in chars.iter().enumerate() {
        sentence.push(ch);
        let is_end = matches!(ch, '.' | '!' | '?' | '…');
        let next_is_space = idx + 1 >= chars.len() || chars[idx + 1].is_whitespace();
        if is_end && next_is_space {
            let trimmed = sentence.trim().to_string();
            if !trimmed.is_empty() {
                sentences.push(trimmed);
            }
            sentence.clear();
        }
    }
    let rem = sentence.trim().to_string();
    if !rem.is_empty() {
        sentences.push(rem);
    }

    for s in sentences {
        if s.chars().count() > max_chars {
            if !current.is_empty() {
                chunks.push(std::mem::take(&mut current));
            }
            let mut piece = String::new();
            for word in s.split_whitespace() {
                if !piece.is_empty() && piece.chars().count() + 1 + word.chars().count() > max_chars
                {
                    chunks.push(std::mem::take(&mut piece));
                }
                if !piece.is_empty() {
                    piece.push(' ');
                }
                piece.push_str(word);
            }
            if !piece.is_empty() {
                chunks.push(piece);
            }
            continue;
        }
        if !current.is_empty() && current.chars().count() + 1 + s.chars().count() > max_chars {
            chunks.push(std::mem::take(&mut current));
        }
        if !current.is_empty() {
            current.push(' ');
        }
        current.push_str(&s);
    }
    if !current.is_empty() {
        chunks.push(current);
    }
    chunks
}

pub fn get_chapter_audio_info(
    paths: &AppPaths,
    book_id: &str,
    chapter_index: i64,
) -> Option<ChapterAudioInfo> {
    let mp3 = chapter_audio_mp3_path(paths, book_id, chapter_index);
    let meta = chapter_audio_meta_path(paths, book_id, chapter_index);
    if !mp3.is_file() {
        return None;
    }
    let size_bytes = std::fs::metadata(&mp3).ok()?.len();
    if let Ok(raw) = std::fs::read_to_string(&meta) {
        if let Ok(mut info) = serde_json::from_str::<ChapterAudioInfo>(&raw) {
            info.file_path = mp3.to_string_lossy().into_owned();
            info.size_bytes = size_bytes;
            return Some(info);
        }
    }
    Some(ChapterAudioInfo {
        book_id: book_id.to_string(),
        chapter_index,
        file_path: mp3.to_string_lossy().into_owned(),
        voice_id: String::new(),
        voice_label: "Audio guardado".to_string(),
        rate: 1.0,
        size_bytes,
        created_at: 0,
    })
}

pub fn list_book_audio_chapters(paths: &AppPaths, book_id: &str) -> Vec<i64> {
    let dir = book_audio_dir(paths, book_id);
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut indices = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if let Some(rest) = name.strip_prefix("ch_").and_then(|s| s.strip_suffix(".mp3")) {
            if let Ok(idx) = rest.parse::<i64>() {
                indices.push(idx);
            }
        }
    }
    indices.sort_unstable();
    indices
}

pub fn delete_chapter_audio(paths: &AppPaths, book_id: &str, chapter_index: i64) -> AppResult<()> {
    let mp3 = chapter_audio_mp3_path(paths, book_id, chapter_index);
    let meta = chapter_audio_meta_path(paths, book_id, chapter_index);
    if mp3.exists() {
        std::fs::remove_file(&mp3)?;
    }
    if meta.exists() {
        let _ = std::fs::remove_file(&meta);
    }
    Ok(())
}

pub async fn generate_chapter_audio<F>(
    paths: &AppPaths,
    book_id: &str,
    chapter_index: i64,
    plain_text: &str,
    voice_id: &str,
    speed: f32,
    on_progress: F,
) -> AppResult<ChapterAudioInfo>
where
    F: Fn(ChapterAudioProgressEvent) + Send + Sync + 'static,
{
    let voice = ONLINE_VOICE_CATALOG
        .iter()
        .find(|v| v.id == voice_id)
        .ok_or_else(|| AppError::NotFound(format!("Voz en línea no encontrada: {voice_id}")))?;

    let chunks = split_text_for_chapter_audio(plain_text, 420);
    if chunks.is_empty() {
        return Err(AppError::InvalidInput(
            "Este capítulo no tiene texto para generar audio".to_string(),
        ));
    }

    let dir = book_audio_dir(paths, book_id);
    std::fs::create_dir_all(&dir)?;

    let part_path = dir.join(format!("ch_{chapter_index}.mp3.part"));
    let final_path = chapter_audio_mp3_path(paths, book_id, chapter_index);
    let meta_path = chapter_audio_meta_path(paths, book_id, chapter_index);

    let total_chunks = chunks.len();
    on_progress(ChapterAudioProgressEvent {
        book_id: book_id.to_string(),
        chapter_index,
        current_chunk: 0,
        total_chunks,
        stage: "generating".to_string(),
        error: None,
    });

    let mut file = tokio::fs::File::create(&part_path).await?;
    for (idx, chunk) in chunks.iter().enumerate() {
        // Sequential synthesis with 1 automatic retry + small polite delay to avoid rate limits
        let mut audio_res = synthesize_online_tts(voice.id, chunk, speed).await;
        if audio_res.is_err() {
            tokio::time::sleep(Duration::from_millis(600)).await;
            audio_res = synthesize_online_tts(voice.id, chunk, speed).await;
        }
        let mp3_bytes = match audio_res {
            Ok(bytes) => bytes,
            Err(err) => {
                drop(file);
                let _ = std::fs::remove_file(&part_path);
                on_progress(ChapterAudioProgressEvent {
                    book_id: book_id.to_string(),
                    chapter_index,
                    current_chunk: idx,
                    total_chunks,
                    stage: "error".to_string(),
                    error: Some(err.to_string()),
                });
                return Err(err);
            }
        };

        if let Err(e) = file.write_all(&mp3_bytes).await {
            drop(file);
            let _ = std::fs::remove_file(&part_path);
            let err = AppError::from(e);
            on_progress(ChapterAudioProgressEvent {
                book_id: book_id.to_string(),
                chapter_index,
                current_chunk: idx,
                total_chunks,
                stage: "error".to_string(),
                error: Some(err.to_string()),
            });
            return Err(err);
        }

        on_progress(ChapterAudioProgressEvent {
            book_id: book_id.to_string(),
            chapter_index,
            current_chunk: idx + 1,
            total_chunks,
            stage: "generating".to_string(),
            error: None,
        });

        if idx + 1 < total_chunks {
            tokio::time::sleep(Duration::from_millis(120)).await;
        }
    }

    file.flush().await?;
    drop(file);

    if final_path.exists() {
        let _ = std::fs::remove_file(&final_path);
    }
    std::fs::rename(&part_path, &final_path)?;

    let size_bytes = std::fs::metadata(&final_path)?.len();
    let created_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64;

    let info = ChapterAudioInfo {
        book_id: book_id.to_string(),
        chapter_index,
        file_path: final_path.to_string_lossy().into_owned(),
        voice_id: voice.id.to_string(),
        voice_label: voice.label.to_string(),
        rate: speed,
        size_bytes,
        created_at,
    };
    let _ = std::fs::write(&meta_path, serde_json::to_string(&info)?);

    on_progress(ChapterAudioProgressEvent {
        book_id: book_id.to_string(),
        chapter_index,
        current_chunk: total_chunks,
        total_chunks,
        stage: "ready".to_string(),
        error: None,
    });

    Ok(info)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_well_formed_sec_ms_gec_v2_token() {
        let token = generate_sec_ms_gec_v2(1_700_000_000.0);
        let parts: Vec<&str> = token.split('-').collect();
        assert_eq!(parts.len(), 2);
        assert_eq!(parts[0].len(), 16);
        assert_eq!(parts[1].len(), 64);
        assert!(parts[0].chars().all(|c| c.is_ascii_hexdigit()));
        assert!(parts[1].chars().all(|c| c.is_ascii_hexdigit()));
    }

    #[test]
    fn formats_rate_percent_cleanly() {
        assert_eq!(format_rate_percent(1.0), "+0%");
        assert_eq!(format_rate_percent(1.2), "+20%");
        assert_eq!(format_rate_percent(0.8), "-20%");
    }

    #[test]
    fn lists_curated_spanish_and_english_online_voices() {
        let voices = list_online_voices();
        assert!(voices.iter().any(|v| v.id == "es-MX-DaliaNeural"));
        assert!(voices.iter().any(|v| v.id == "es-ES-ElviraNeural"));
        assert!(voices.iter().any(|v| v.id == "en-US-AriaNeural"));
    }
}
