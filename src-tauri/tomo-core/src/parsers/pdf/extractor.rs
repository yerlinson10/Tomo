use crate::error::{AppError, AppResult};
use crate::parsers::local_path_to_file_url;
use crate::parsers::pdf::{ExtractedImage, ExtractedPage, PdfExtractor, TextSpan};
use crate::parsers::sanitize::escape_html;
use lopdf::content::Content;
use lopdf::{Document, Object, ObjectId};
use std::collections::HashMap;
use std::path::Path;

pub struct LopdfExtractor;

#[derive(Debug, Clone)]
struct FontDecoder {
    is_bold: bool,
    is_two_byte: bool,
    to_unicode: HashMap<u32, String>,
    differences: HashMap<u8, String>,
    is_mac_roman: bool,
}

impl Default for FontDecoder {
    fn default() -> Self {
        Self {
            is_bold: false,
            is_two_byte: false,
            to_unicode: HashMap::new(),
            differences: HashMap::new(),
            is_mac_roman: false,
        }
    }
}

impl FontDecoder {
    fn decode_bytes(&self, bytes: &[u8]) -> String {
        if bytes.starts_with(&[0xFE, 0xFF]) && bytes.len() >= 4 && bytes.len() % 2 == 0 {
            let u16s: Vec<u16> = bytes[2..]
                .chunks_exact(2)
                .map(|c| u16::from_be_bytes([c[0], c[1]]))
                .collect();
            return clean_control_chars(&String::from_utf16_lossy(&u16s));
        }

        // 1. Prefer /ToUnicode CMap when present (handles Chrome, Google Docs, Word, Skia, LaTeX, Identity-H)
        if !self.to_unicode.is_empty() {
            let mut out = String::with_capacity(bytes.len());
            if self.is_two_byte {
                let mut i = 0;
                while i + 1 < bytes.len() {
                    let code = u16::from_be_bytes([bytes[i], bytes[i + 1]]) as u32;
                    if let Some(mapped) = self.to_unicode.get(&code) {
                        out.push_str(mapped);
                    } else if code == 0 {
                        // Ignore NUL glyph padding
                    } else if let Some(ch) = char::from_u32(code) {
                        if !ch.is_control() {
                            out.push(ch);
                        }
                    }
                    i += 2;
                }
                // Handle trailing odd byte gracefully if any
                if i < bytes.len() {
                    let code = bytes[i] as u32;
                    if let Some(mapped) = self.to_unicode.get(&code) {
                        out.push_str(mapped);
                    }
                }
            } else {
                for &b in bytes {
                    let code = b as u32;
                    if let Some(mapped) = self.to_unicode.get(&code) {
                        out.push_str(mapped);
                    } else if let Some(diff) = self.differences.get(&b) {
                        out.push_str(diff);
                    } else {
                        out.push(decode_single_byte(b, self.is_mac_roman));
                    }
                }
            }
            return clean_control_chars(&out);
        }

        // 2. Two-byte CID font without ToUnicode: interpret as UTF-16BE if printable
        if self.is_two_byte && bytes.len() % 2 == 0 {
            let u16s: Vec<u16> = bytes
                .chunks_exact(2)
                .map(|c| u16::from_be_bytes([c[0], c[1]]))
                .collect();
            let decoded = String::from_utf16_lossy(&u16s);
            return clean_control_chars(&decoded);
        }

        // 3. Single-byte WinAnsi / MacRoman + /Differences
        let mut out = String::with_capacity(bytes.len());
        for &b in bytes {
            if let Some(diff) = self.differences.get(&b) {
                out.push_str(diff);
            } else {
                out.push(decode_single_byte(b, self.is_mac_roman));
            }
        }
        clean_control_chars(&out)
    }
}

fn clean_control_chars(s: &str) -> String {
    s.chars()
        .filter_map(|c| match c {
            '\u{00A0}' | '\t' | '\n' | '\r' => Some(' '),
            '\u{0000}'..='\u{0008}'
            | '\u{000B}'..='\u{001F}'
            | '\u{007F}'
            | '\u{FFFD}'
            | '\u{FEFF}' => None,
            other => Some(other),
        })
        .collect()
}

fn decode_single_byte(b: u8, is_mac_roman: bool) -> char {
    if b < 0x80 {
        return b as char;
    }
    if is_mac_roman {
        return match b {
            0x80 => 'Ä', 0x81 => 'Å', 0x82 => 'Ç', 0x83 => 'É', 0x84 => 'Ñ', 0x85 => 'Ö',
            0x86 => 'Ü', 0x87 => 'á', 0x88 => 'à', 0x89 => 'â', 0x8A => 'ä', 0x8B => 'ã',
            0x8C => 'å', 0x8D => 'ç', 0x8E => 'é', 0x8F => 'è', 0x90 => 'ê', 0x91 => 'ë',
            0x92 => 'í', 0x93 => 'ì', 0x94 => 'î', 0x95 => 'ï', 0x96 => 'ñ', 0x97 => 'ó',
            0x98 => 'ò', 0x99 => 'ô', 0x9A => 'ö', 0x9B => 'õ', 0x9C => 'ú', 0x9D => 'ù',
            0x9E => 'û', 0x9F => 'ü', 0xA5 => '•', 0xC1 => '¡', 0xC0 => '¿', 0xD0 => '–',
            0xD1 => '—', 0xD2 => '“', 0xD3 => '”', 0xD4 => '‘', 0xD5 => '’', 0xE7 => 'Á',
            0xEA => 'Í', 0xEE => 'Ó', 0xF2 => 'Ú',
            _ => b as char,
        };
    }
    // WinAnsiEncoding (Windows-1252)
    match b {
        0x80 => '€', 0x82 => '‚', 0x83 => 'ƒ', 0x84 => '„', 0x85 => '…', 0x86 => '†',
        0x87 => '‡', 0x88 => 'ˆ', 0x89 => '‰', 0x8A => 'Š', 0x8B => '‹', 0x8C => 'Œ',
        0x8E => 'Ž', 0x91 => '‘', 0x92 => '’', 0x93 => '“', 0x94 => '”', 0x95 => '•',
        0x96 => '–', 0x97 => '—', 0x98 => '˜', 0x99 => '™', 0x9A => 'š', 0x9B => '›',
        0x9C => 'œ', 0x9E => 'ž', 0x9F => 'Ÿ',
        _ => b as char,
    }
}

fn glyph_name_to_unicode(name: &str) -> Option<String> {
    if name.len() == 1 {
        return Some(name.to_string());
    }
    if let Some(hex) = name.strip_prefix("uni") {
        if hex.len() >= 4 && hex.len() % 4 == 0 {
            let mut u16s = Vec::new();
            for chunk in hex.as_bytes().chunks_exact(4) {
                if let Ok(s) = std::str::from_utf8(chunk) {
                    if let Ok(v) = u16::from_str_radix(s, 16) {
                        u16s.push(v);
                    }
                }
            }
            if !u16s.is_empty() {
                return Some(String::from_utf16_lossy(&u16s));
            }
        }
    }
    let mapped = match name {
        "space" | "nbspace" => " ",
        "exclam" => "!", "quotedbl" => "\"", "numbersign" => "#", "dollar" => "$",
        "percent" => "%", "ampersand" => "&", "quotesingle" => "'", "parenleft" => "(",
        "parenright" => ")", "asterisk" => "*", "plus" => "+", "comma" => ",",
        "hyphen" | "minus" => "-", "period" => ".", "slash" => "/", "colon" => ":",
        "semicolon" => ";", "less" => "<", "equal" => "=", "greater" => ">",
        "question" => "?", "at" => "@", "bracketleft" => "[", "backslash" => "\\",
        "bracketright" => "]", "underscore" => "_", "braceleft" => "{", "bar" => "|",
        "braceright" => "}", "asciitilde" => "~",
        "zero" => "0", "one" => "1", "two" => "2", "three" => "3", "four" => "4",
        "five" => "5", "six" => "6", "seven" => "7", "eight" => "8", "nine" => "9",
        "aacute" => "á", "eacute" => "é", "iacute" => "í", "oacute" => "ó", "uacute" => "ú",
        "Aacute" => "Á", "Eacute" => "É", "Iacute" => "Í", "Oacute" => "Ó", "Uacute" => "Ú",
        "ntilde" => "ñ", "Ntilde" => "Ñ", "udieresis" => "ü", "Udieresis" => "Ü",
        "exclamdown" => "¡", "questiondown" => "¿", "guillemotleft" => "«",
        "guillemotright" => "»", "endash" => "–", "emdash" => "—", "bullet" => "•",
        "ellipsis" => "…", "quotedblleft" => "“", "quotedblright" => "”",
        "quoteleft" => "‘", "quoteright" => "’", "Euro" => "€",
        "fi" => "fi", "fl" => "fl", "ff" => "ff", "ffi" => "ffi", "ffl" => "ffl",
        _ => return None,
    };
    Some(mapped.to_string())
}

fn decode_hex_utf16(hex: &str) -> Option<String> {
    let clean: String = hex.chars().filter(|c| c.is_ascii_hexdigit()).collect();
    if clean.is_empty() {
        return None;
    }
    if clean.len() <= 2 {
        let b = u8::from_str_radix(&clean, 16).ok()?;
        return Some((b as char).to_string());
    }
    let padded = if clean.len() % 4 != 0 {
        format!("{}{clean}", "0".repeat(4 - (clean.len() % 4)))
    } else {
        clean
    };
    let mut u16s = Vec::with_capacity(padded.len() / 4);
    for chunk in padded.as_bytes().chunks_exact(4) {
        let s = std::str::from_utf8(chunk).ok()?;
        u16s.push(u16::from_str_radix(s, 16).ok()?);
    }
    Some(String::from_utf16_lossy(&u16s))
}

fn parse_hex_u32(hex: &str) -> Option<(u32, usize)> {
    let clean: String = hex.chars().filter(|c| c.is_ascii_hexdigit()).collect();
    if clean.is_empty() || clean.len() > 8 {
        return None;
    }
    let val = u32::from_str_radix(&clean, 16).ok()?;
    let byte_len = (clean.len() + 1) / 2;
    Some((val, byte_len))
}

fn extract_hex_tokens(line: &str) -> Vec<&str> {
    let mut tokens = Vec::new();
    let mut rest = line;
    while let Some(start) = rest.find('<') {
        let after = &rest[start + 1..];
        let Some(end) = after.find('>') else {
            break;
        };
        tokens.push(&after[..end]);
        rest = &after[end + 1..];
    }
    tokens
}

/// Parses a PDF `/ToUnicode` CMap stream (`begincodespacerange`, `beginbfchar`, `beginbfrange`).
fn parse_to_unicode_cmap(cmap_bytes: &[u8]) -> (HashMap<u32, String>, bool) {
    let text = String::from_utf8_lossy(cmap_bytes);
    let mut map: HashMap<u32, String> = HashMap::new();
    let mut max_code_bytes = 1usize;

    enum Section {
        None,
        CodeSpace,
        BfChar,
        BfRange,
    }

    let mut section = Section::None;
    let mut pending_tokens: Vec<String> = Vec::new();
    let mut in_array = false;
    let mut range_start: u32 = 0;
    let mut range_end: u32 = 0;
    let mut array_items: Vec<String> = Vec::new();

    // Normalize section markers onto their own lines so single-line CMaps parse identically
    let normalized = text
        .replace("begincodespacerange", "\nbegincodespacerange\n")
        .replace("endcodespacerange", "\nendcodespacerange\n")
        .replace("beginbfchar", "\nbeginbfchar\n")
        .replace("endbfchar", "\nendbfchar\n")
        .replace("beginbfrange", "\nbeginbfrange\n")
        .replace("endbfrange", "\nendbfrange\n");

    for raw_line in normalized.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('%') {
            continue;
        }
        if line.contains("begincodespacerange") {
            section = Section::CodeSpace;
            continue;
        } else if line.contains("endcodespacerange") {
            section = Section::None;
            continue;
        } else if line.contains("beginbfchar") {
            section = Section::BfChar;
            pending_tokens.clear();
            continue;
        } else if line.contains("endbfchar") {
            section = Section::None;
            pending_tokens.clear();
            continue;
        } else if line.contains("beginbfrange") {
            section = Section::BfRange;
            pending_tokens.clear();
            in_array = false;
            continue;
        } else if line.contains("endbfrange") {
            section = Section::None;
            pending_tokens.clear();
            in_array = false;
            continue;
        }

        match section {
            Section::CodeSpace => {
                for tok in extract_hex_tokens(line) {
                    if let Some((_, blen)) = parse_hex_u32(tok) {
                        max_code_bytes = max_code_bytes.max(blen);
                    }
                }
            }
            Section::BfChar => {
                for tok in extract_hex_tokens(line) {
                    pending_tokens.push(tok.to_string());
                }
                while pending_tokens.len() >= 2 {
                    let src = pending_tokens.remove(0);
                    let dst = pending_tokens.remove(0);
                    if let (Some((code, blen)), Some(unicode)) =
                        (parse_hex_u32(&src), decode_hex_utf16(&dst))
                    {
                        max_code_bytes = max_code_bytes.max(blen);
                        map.insert(code, unicode);
                    }
                }
            }
            Section::BfRange => {
                if in_array || line.contains('[') {
                    if !in_array {
                        if let Some(bracket_pos) = line.find('[') {
                            let before = &line[..bracket_pos];
                            for tok in extract_hex_tokens(before) {
                                pending_tokens.push(tok.to_string());
                            }
                            if pending_tokens.len() >= 2 {
                                let s_tok = pending_tokens.remove(0);
                                let e_tok = pending_tokens.remove(0);
                                if let (Some((s, b1)), Some((e, b2))) =
                                    (parse_hex_u32(&s_tok), parse_hex_u32(&e_tok))
                                {
                                    range_start = s;
                                    range_end = e;
                                    max_code_bytes = max_code_bytes.max(b1).max(b2);
                                }
                            }
                            in_array = true;
                            array_items.clear();
                            let after = &line[bracket_pos + 1..];
                            for tok in extract_hex_tokens(after) {
                                array_items.push(tok.to_string());
                            }
                            if after.contains(']') {
                                in_array = false;
                                for (idx, item) in array_items.iter().enumerate() {
                                    let code = range_start.saturating_add(idx as u32);
                                    if code > range_end {
                                        break;
                                    }
                                    if let Some(u) = decode_hex_utf16(item) {
                                        map.insert(code, u);
                                    }
                                }
                                array_items.clear();
                            }
                        }
                    } else {
                        for tok in extract_hex_tokens(line) {
                            array_items.push(tok.to_string());
                        }
                        if line.contains(']') {
                            in_array = false;
                            for (idx, item) in array_items.iter().enumerate() {
                                let code = range_start.saturating_add(idx as u32);
                                if code > range_end {
                                    break;
                                }
                                if let Some(u) = decode_hex_utf16(item) {
                                    map.insert(code, u);
                                }
                            }
                            array_items.clear();
                        }
                    }
                } else {
                    for tok in extract_hex_tokens(line) {
                        pending_tokens.push(tok.to_string());
                    }
                    while pending_tokens.len() >= 3 {
                        let s_tok = pending_tokens.remove(0);
                        let e_tok = pending_tokens.remove(0);
                        let d_tok = pending_tokens.remove(0);
                        if let (Some((s, b1)), Some((e, b2)), Some(base_u)) = (
                            parse_hex_u32(&s_tok),
                            parse_hex_u32(&e_tok),
                            decode_hex_utf16(&d_tok),
                        ) {
                            max_code_bytes = max_code_bytes.max(b1).max(b2);
                            let mut u16s: Vec<u16> = base_u.encode_utf16().collect();
                            let count = e.saturating_sub(s).min(4096);
                            if let Some(&orig_last) = u16s.last() {
                                let last_idx = u16s.len() - 1;
                                for offset in 0..=count {
                                    u16s[last_idx] = orig_last.wrapping_add(offset as u16);
                                    map.insert(s + offset, String::from_utf16_lossy(&u16s));
                                }
                            }
                        }
                    }
                }
            }
            Section::None => {}
        }
    }

    (map, max_code_bytes >= 2)
}

fn build_font_decoder(doc: &Document, font_obj: &Object) -> FontDecoder {
    let mut dec = FontDecoder::default();
    let Ok(fd) = font_obj.as_dict() else {
        return dec;
    };

    if let Ok(bf) = fd.get(b"BaseFont").and_then(|o| o.as_name()) {
        let s = String::from_utf8_lossy(bf).to_ascii_lowercase();
        dec.is_bold = s.contains("bold") || s.contains("black") || s.contains("heavy") || s.contains("semibold");
    }
    if !dec.is_bold {
        if let Ok(desc_obj) = fd.get(b"DescendantFonts") {
            if let Ok((_, Object::Array(arr))) = doc.dereference(desc_obj) {
                if let Some(first) = arr.first() {
                    if let Ok((_, Object::Dictionary(d))) = doc.dereference(first) {
                        if let Ok(bf) = d.get(b"BaseFont").and_then(|o| o.as_name()) {
                            let s = String::from_utf8_lossy(bf).to_ascii_lowercase();
                            dec.is_bold = s.contains("bold") || s.contains("black") || s.contains("heavy") || s.contains("semibold");
                        }
                    }
                }
            }
        }
    }

    let subtype_is_type0 = fd
        .get(b"Subtype")
        .and_then(|o| o.as_name())
        .is_ok_and(|n| n == b"Type0");
    if subtype_is_type0 {
        dec.is_two_byte = true;
    }

    // Parse /Encoding
    if let Ok(enc_obj) = fd.get(b"Encoding") {
        if let Ok((_, enc_deref)) = doc.dereference(enc_obj) {
            match enc_deref {
                Object::Name(n) => {
                    if n == b"Identity-H" || n == b"Identity-V" {
                        dec.is_two_byte = true;
                    } else if n == b"MacRomanEncoding" {
                        dec.is_mac_roman = true;
                    }
                }
                Object::Dictionary(enc_dict) => {
                    if enc_dict
                        .get(b"BaseEncoding")
                        .and_then(|o| o.as_name())
                        .is_ok_and(|n| n == b"MacRomanEncoding")
                    {
                        dec.is_mac_roman = true;
                    }
                    if let Ok(diffs_obj) = enc_dict.get(b"Differences") {
                        if let Ok((_, Object::Array(arr))) = doc.dereference(diffs_obj) {
                            let mut code: u16 = 0;
                            for item in arr {
                                match item {
                                    Object::Integer(n) if *n >= 0 && *n <= 255 => {
                                        code = *n as u16;
                                    }
                                    Object::Name(gname) => {
                                        if code <= 255 {
                                            let gs = String::from_utf8_lossy(gname);
                                            if let Some(u) = glyph_name_to_unicode(&gs) {
                                                dec.differences.insert(code as u8, u);
                                            }
                                            code += 1;
                                        }
                                    }
                                    _ => {}
                                }
                            }
                        }
                    }
                }
                _ => {}
            }
        }
    }

    // Parse /ToUnicode CMap stream (authoritative Unicode mapping)
    if let Ok(tu_obj) = fd.get(b"ToUnicode") {
        if let Ok((_, tu_deref)) = doc.dereference(tu_obj) {
            if let Ok(stream) = tu_deref.as_stream() {
                let raw = stream
                    .decompressed_content()
                    .unwrap_or_else(|_| stream.content.clone());
                let (map, two_byte) = parse_to_unicode_cmap(&raw);
                if !map.is_empty() {
                    dec.to_unicode = map;
                    dec.is_two_byte = two_byte || subtype_is_type0;
                }
            }
        }
    }

    dec
}

/// Collects all resource dictionaries for a page: both inline `/Resources` and
/// indirect `/Resources` references returned in the second tuple element of
/// `lopdf::Document::get_page_resources`.
fn collect_page_resource_dicts<'a>(doc: &'a Document, page_id: ObjectId) -> Vec<&'a lopdf::Dictionary> {
    let mut dicts = Vec::new();
    if let Ok((res_opt, res_ids)) = doc.get_page_resources(page_id) {
        if let Some(d) = res_opt {
            dicts.push(d);
        }
        for oid in res_ids {
            if let Ok(d) = doc.get_dictionary(oid) {
                dicts.push(d);
            }
        }
    }
    dicts
}

fn page_font_decoders(
    doc: &Document,
    page_id: ObjectId,
    cache: &mut HashMap<ObjectId, FontDecoder>,
) -> HashMap<Vec<u8>, FontDecoder> {
    let mut map = HashMap::new();
    for res in collect_page_resource_dicts(doc, page_id) {
        let Ok(fonts_obj) = res.get(b"Font") else {
            continue;
        };
        let Ok((_, fonts_deref)) = doc.dereference(fonts_obj) else {
            continue;
        };
        let Ok(fonts_dict) = fonts_deref.as_dict() else {
            continue;
        };

        for (name, val) in fonts_dict.iter() {
            let decoder = if let Ok(oid) = val.as_reference() {
                if let Some(cached) = cache.get(&oid) {
                    cached.clone()
                } else {
                    let built = doc
                        .get_object(oid)
                        .map(|obj| build_font_decoder(doc, obj))
                        .unwrap_or_default();
                    cache.insert(oid, built.clone());
                    built
                }
            } else {
                build_font_decoder(doc, val)
            };
            map.insert(name.clone(), decoder);
        }
    }
    map
}

fn get_page_box(doc: &Document, page_id: ObjectId) -> (f32, f32) {
    let mut current = Some(page_id);
    while let Some(oid) = current {
        if let Ok(dict) = doc.get_dictionary(oid) {
            if let Ok(obj) = dict.get(b"MediaBox") {
                if let Ok(arr) = doc.dereference(obj).and_then(|(_, o)| o.as_array()) {
                    if arr.len() >= 4 {
                        let x0 = num_val(&arr[0]).unwrap_or(0.0);
                        let y0 = num_val(&arr[1]).unwrap_or(0.0);
                        let x1 = num_val(&arr[2]).unwrap_or(612.0);
                        let y1 = num_val(&arr[3]).unwrap_or(792.0);
                        return ((x1 - x0).abs().max(1.0), (y1 - y0).abs().max(1.0));
                    }
                }
            }
            current = dict.get(b"Parent").ok().and_then(|p| p.as_reference().ok());
        } else {
            break;
        }
    }
    (612.0, 792.0)
}

fn num_val(obj: &Object) -> Option<f32> {
    match obj {
        Object::Integer(i) => Some(*i as f32),
        Object::Real(f) => Some(*f),
        _ => None,
    }
}

fn page_xobjects<'a>(doc: &'a Document, page_id: ObjectId) -> HashMap<Vec<u8>, Object> {
    let mut map = HashMap::new();
    for res in collect_page_resource_dicts(doc, page_id) {
        let Ok(xobj_entry) = res.get(b"XObject") else {
            continue;
        };
        let Ok((_, xobj_deref)) = doc.dereference(xobj_entry) else {
            continue;
        };
        let Ok(xobj_dict) = xobj_deref.as_dict() else {
            continue;
        };
        for (name, obj) in xobj_dict.iter() {
            map.entry(name.clone()).or_insert_with(|| obj.clone());
        }
    }
    map
}

#[derive(Debug, Clone, Copy)]
struct Matrix2D {
    a: f32,
    b: f32,
    c: f32,
    d: f32,
    e: f32,
    f: f32,
}

impl Matrix2D {
    fn identity() -> Self {
        Self {
            a: 1.0,
            b: 0.0,
            c: 0.0,
            d: 1.0,
            e: 0.0,
            f: 0.0,
        }
    }

    /// Concatenates `next` onto `self` per PDF `cm` spec (`next * self`).
    fn concat(self, next: Self) -> Self {
        Self {
            a: next.a * self.a + next.b * self.c,
            b: next.a * self.b + next.b * self.d,
            c: next.c * self.a + next.d * self.c,
            d: next.c * self.b + next.d * self.d,
            e: next.e * self.a + next.f * self.c + self.e,
            f: next.e * self.b + next.f * self.d + self.f,
        }
    }
}

fn save_xobject_image(
    doc: &Document,
    xobj: &Object,
    name: &[u8],
    page_number: u32,
    assets_dir: &Path,
    saved_cache: &mut HashMap<ObjectId, String>,
) -> Option<(String, String)> {
    let oid_opt = xobj.as_reference().ok();
    if let Some(oid) = oid_opt {
        if let Some(existing) = saved_cache.get(&oid) {
            let key = format!("oid:{}_{}", oid.0, oid.1);
            return Some((existing.clone(), key));
        }
    }

    let (_, deref) = doc.dereference(xobj).ok()?;
    let stream = deref.as_stream().ok()?;
    let is_image = stream
        .dict
        .get(b"Subtype")
        .ok()
        .and_then(|s| s.as_name().ok())
        .is_some_and(|n| n == b"Image");
    if !is_image {
        return None;
    }

    let filter = stream
        .dict
        .get(b"Filter")
        .ok()
        .and_then(|f| f.as_name().ok());
    if filter != Some(b"DCTDecode") {
        return None;
    }

    let safe = String::from_utf8_lossy(name).replace(|c: char| !c.is_alphanumeric(), "_");
    let file_name = if let Some(oid) = oid_opt {
        format!("pdf_img_{}_{}.jpg", oid.0, oid.1)
    } else {
        format!("pdf_p{page_number}_{safe}.jpg")
    };
    let path = assets_dir.join(&file_name);
    if !path.exists() {
        std::fs::write(&path, &stream.content).ok()?;
    }
    let url = local_path_to_file_url(&path);
    let key = if let Some(oid) = oid_opt {
        saved_cache.insert(oid, url.clone());
        format!("oid:{}_{}", oid.0, oid.1)
    } else {
        url.clone()
    };
    Some((url, key))
}

fn extract_single_page(
    doc: &Document,
    page_number: u32,
    page_id: ObjectId,
    assets_dir: Option<&Path>,
    font_cache: &mut HashMap<ObjectId, FontDecoder>,
    image_cache: &mut HashMap<ObjectId, String>,
) -> ExtractedPage {
    let (width, height) = get_page_box(doc, page_id);
    let fonts = page_font_decoders(doc, page_id, font_cache);
    let xobjects = if assets_dir.is_some() {
        page_xobjects(doc, page_id)
    } else {
        HashMap::new()
    };
    let default_font = FontDecoder::default();
    let mut spans = Vec::new();
    let mut images = Vec::new();

    if let Ok(content_bytes) = doc.get_page_content(page_id) {
        if let Ok(content) = Content::decode(&content_bytes) {
            let mut cur_x = 0.0f32;
            let mut cur_y = 0.0f32;
            let mut line_x = 0.0f32;
            let mut line_y = 0.0f32;
            let mut raw_font_size = 11.0f32;
            let mut tm_scale = 1.0f32;
            let mut leading = 14.0f32;
            let mut active_font: &FontDecoder = &default_font;
            let mut ctm = Matrix2D::identity();
            let mut ctm_stack: Vec<Matrix2D> = Vec::new();

            let emit_text = |text: String,
                             spans: &mut Vec<TextSpan>,
                             cur_x: &mut f32,
                             cur_y: f32,
                             eff_size: f32,
                             is_bold: bool| {
                if !text.trim().is_empty() {
                    let est_w = text.chars().count() as f32 * eff_size * 0.48;
                    spans.push(TextSpan {
                        text,
                        x: *cur_x,
                        y: cur_y,
                        width: est_w,
                        height: eff_size,
                        font_size: eff_size,
                        is_bold,
                    });
                    *cur_x += est_w;
                }
            };

            for op in &content.operations {
                match op.operator.as_str() {
                    "q" => ctm_stack.push(ctm),
                    "Q" => {
                        if let Some(prev) = ctm_stack.pop() {
                            ctm = prev;
                        }
                    }
                    "cm" if op.operands.len() >= 6 => {
                        let m = Matrix2D {
                            a: num_val(&op.operands[0]).unwrap_or(1.0),
                            b: num_val(&op.operands[1]).unwrap_or(0.0),
                            c: num_val(&op.operands[2]).unwrap_or(0.0),
                            d: num_val(&op.operands[3]).unwrap_or(1.0),
                            e: num_val(&op.operands[4]).unwrap_or(0.0),
                            f: num_val(&op.operands[5]).unwrap_or(0.0),
                        };
                        ctm = ctm.concat(m);
                    }
                    "Do" if !op.operands.is_empty() => {
                        if let (Some(dir), Ok(xname)) = (assets_dir, op.operands[0].as_name()) {
                            if let Some(xobj) = xobjects.get(xname) {
                                // Only extract images actually drawn on this page with reasonable size
                                let drawn_w = (ctm.a * ctm.a + ctm.b * ctm.b).sqrt();
                                let drawn_h = (ctm.c * ctm.c + ctm.d * ctm.d).sqrt();
                                let is_tiny_decor = drawn_w < 24.0 || drawn_h < 24.0;
                                if !is_tiny_decor {
                                    if let Some((file_path, dedup_key)) = save_xobject_image(
                                        doc,
                                        xobj,
                                        xname,
                                        page_number,
                                        dir,
                                        image_cache,
                                    ) {
                                        let y_center = ctm.f + ctm.d * 0.5;
                                        images.push(ExtractedImage {
                                            file_path,
                                            y: y_center.clamp(0.0, height),
                                            alt: format!("Imagen página {page_number}"),
                                            dedup_key,
                                        });
                                    }
                                }
                            }
                        }
                    }
                    "BT" => {
                        cur_x = 0.0;
                        cur_y = 0.0;
                        line_x = 0.0;
                        line_y = 0.0;
                        tm_scale = 1.0;
                    }
                    "Tf" if op.operands.len() >= 2 => {
                        if let Ok(fname) = op.operands[0].as_name() {
                            active_font = fonts.get(fname).unwrap_or(&default_font);
                        }
                        if let Some(sz) = num_val(&op.operands[1]) {
                            raw_font_size = sz.abs().max(0.5);
                        }
                    }
                    "TL" if !op.operands.is_empty() => {
                        if let Some(l) = num_val(&op.operands[0]) {
                            leading = l;
                        }
                    }
                    "Tm" if op.operands.len() >= 6 => {
                        let a = num_val(&op.operands[0]).unwrap_or(1.0);
                        let b = num_val(&op.operands[1]).unwrap_or(0.0);
                        let d = num_val(&op.operands[3]).unwrap_or(1.0);
                        let e = num_val(&op.operands[4]).unwrap_or(0.0);
                        let f = num_val(&op.operands[5]).unwrap_or(0.0);
                        cur_x = e;
                        cur_y = f;
                        line_x = e;
                        line_y = f;
                        let sx = (a * a + b * b).sqrt();
                        tm_scale = sx.max(d.abs()).max(0.1);
                    }
                    "Td" if op.operands.len() >= 2 => {
                        let tx = num_val(&op.operands[0]).unwrap_or(0.0) * tm_scale;
                        let ty = num_val(&op.operands[1]).unwrap_or(0.0) * tm_scale;
                        line_x += tx;
                        line_y += ty;
                        cur_x = line_x;
                        cur_y = line_y;
                    }
                    "TD" if op.operands.len() >= 2 => {
                        let raw_ty = num_val(&op.operands[1]).unwrap_or(0.0);
                        leading = -raw_ty;
                        let tx = num_val(&op.operands[0]).unwrap_or(0.0) * tm_scale;
                        let ty = raw_ty * tm_scale;
                        line_x += tx;
                        line_y += ty;
                        cur_x = line_x;
                        cur_y = line_y;
                    }
                    "T*" => {
                        line_y -= leading * tm_scale;
                        cur_x = line_x;
                        cur_y = line_y;
                    }
                    "Tj" if !op.operands.is_empty() => {
                        if let Ok(bytes) = op.operands[0].as_str() {
                            let eff_size = (raw_font_size * tm_scale).clamp(4.0, 72.0);
                            let text = active_font.decode_bytes(bytes);
                            emit_text(text, &mut spans, &mut cur_x, cur_y, eff_size, active_font.is_bold);
                        }
                    }
                    "'" if !op.operands.is_empty() => {
                        line_y -= leading * tm_scale;
                        cur_x = line_x;
                        cur_y = line_y;
                        if let Ok(bytes) = op.operands[0].as_str() {
                            let eff_size = (raw_font_size * tm_scale).clamp(4.0, 72.0);
                            let text = active_font.decode_bytes(bytes);
                            emit_text(text, &mut spans, &mut cur_x, cur_y, eff_size, active_font.is_bold);
                        }
                    }
                    "\"" if op.operands.len() >= 3 => {
                        line_y -= leading * tm_scale;
                        cur_x = line_x;
                        cur_y = line_y;
                        if let Ok(bytes) = op.operands[2].as_str() {
                            let eff_size = (raw_font_size * tm_scale).clamp(4.0, 72.0);
                            let text = active_font.decode_bytes(bytes);
                            emit_text(text, &mut spans, &mut cur_x, cur_y, eff_size, active_font.is_bold);
                        }
                    }
                    "TJ" if !op.operands.is_empty() => {
                        if let Ok(arr) = op.operands[0].as_array() {
                            let eff_size = (raw_font_size * tm_scale).clamp(4.0, 72.0);
                            let mut combined = String::new();
                            for item in arr {
                                match item {
                                    Object::String(bytes, _) => {
                                        combined.push_str(&active_font.decode_bytes(bytes));
                                    }
                                    Object::Integer(n) if *n <= -180 => {
                                        if !combined.ends_with(' ') {
                                            combined.push(' ');
                                        }
                                    }
                                    Object::Real(r) if *r <= -180.0 => {
                                        if !combined.ends_with(' ') {
                                            combined.push(' ');
                                        }
                                    }
                                    _ => {}
                                }
                            }
                            emit_text(
                                combined,
                                &mut spans,
                                &mut cur_x,
                                cur_y,
                                eff_size,
                                active_font.is_bold,
                            );
                        }
                    }
                    _ => {}
                }
            }
        }
    }

    ExtractedPage {
        page_number,
        width,
        height,
        spans,
        images,
    }
}

impl PdfExtractor for LopdfExtractor {
    fn extract_pages(&self, file_path: &Path, assets_dir: &Path) -> AppResult<Vec<ExtractedPage>> {
        let doc = Document::load(file_path)
            .map_err(|e| AppError::Parse(format!("Failed to load PDF: {e}")))?;
        let mut font_cache: HashMap<ObjectId, FontDecoder> = HashMap::new();
        let mut image_cache: HashMap<ObjectId, String> = HashMap::new();
        let mut pages = Vec::new();
        for (page_num, page_id) in doc.get_pages() {
            pages.push(extract_single_page(
                &doc,
                page_num,
                page_id,
                Some(assets_dir),
                &mut font_cache,
                &mut image_cache,
            ));
        }
        if pages.is_empty() {
            return Err(AppError::Parse("PDF contains no pages".to_string()));
        }
        Ok(pages)
    }
}

/// Generates and caches a crisp offline SVG snapshot of the requested original
/// PDF page using the exact `(x, y)` coordinates and decoded Unicode text spans.
pub fn render_pdf_page_cached(
    pdf_path: &Path,
    cache_dir: &Path,
    page_number: u32,
    width_px: u32,
) -> AppResult<String> {
    std::fs::create_dir_all(cache_dir)?;
    let target = cache_dir.join(format!("p{page_number}.svg"));
    if target.exists() {
        return Ok(target.to_string_lossy().into_owned());
    }

    let doc = Document::load(pdf_path)
        .map_err(|e| AppError::Parse(format!("Failed to load PDF: {e}")))?;
    let pages = doc.get_pages();
    let page_id = pages
        .get(&page_number)
        .copied()
        .ok_or_else(|| AppError::NotFound(format!("PDF page {page_number}")))?;

    let mut font_cache: HashMap<ObjectId, FontDecoder> = HashMap::new();
    let mut image_cache: HashMap<ObjectId, String> = HashMap::new();
    let page = extract_single_page(
        &doc,
        page_number,
        page_id,
        None,
        &mut font_cache,
        &mut image_cache,
    );
    let view_w = page.width.max(1.0);
    let view_h = page.height.max(1.0);
    let target_w = width_px.clamp(320, 2400);
    let target_h = ((target_w as f32) * (view_h / view_w)).round() as u32;

    let mut svg = format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {view_w:.1} {view_h:.1}" width="{target_w}" height="{target_h}"><rect width="100%" height="100%" fill="#ffffff"/>"##
    );
    for sp in &page.spans {
        let svg_y = view_h - sp.y;
        let weight = if sp.is_bold { "700" } else { "400" };
        svg.push_str(&format!(
            r##"<text x="{:.1}" y="{svg_y:.1}" font-size="{:.1}" font-weight="{weight}" fill="#181816" font-family="serif">{}</text>"##,
            sp.x,
            sp.font_size.max(6.0),
            escape_html(&sp.text)
        ));
    }
    svg.push_str("</svg>");
    std::fs::write(&target, svg)?;
    Ok(target.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use lopdf::content::Operation;
    use lopdf::{dictionary, Stream, StringFormat};

    fn create_minimal_pdf(path: &Path) {
        let mut doc = Document::with_version("1.5");
        let pages_id = doc.new_object_id();
        let font_id = doc.add_object(dictionary! {
            "Type" => "Font",
            "Subtype" => "Type1",
            "BaseFont" => "Helvetica",
        });
        let resources_id = doc.add_object(dictionary! {
            "Font" => dictionary! { "F1" => font_id },
        });
        let content = Content {
            operations: vec![
                Operation::new("BT", vec![]),
                Operation::new("Tf", vec!["F1".into(), 18.into()]),
                Operation::new("Td", vec![72.into(), 700.into()]),
                Operation::new("Tj", vec![Object::string_literal("Titulo PDF")]),
                Operation::new("Tf", vec!["F1".into(), 11.into()]),
                Operation::new("Td", vec![0.into(), (-30).into()]),
                Operation::new("Tj", vec![Object::string_literal("Primer parrafo de prueba.")]),
                Operation::new("ET", vec![]),
            ],
        };
        let content_id = doc.add_object(Stream::new(dictionary! {}, content.encode().unwrap()));
        let page_id = doc.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => pages_id,
            "Contents" => content_id,
            "Resources" => resources_id,
            "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
        });
        let pages = dictionary! {
            "Type" => "Pages",
            "Kids" => vec![page_id.into()],
            "Count" => 1,
        };
        doc.objects.insert(pages_id, Object::Dictionary(pages));
        let catalog_id = doc.add_object(dictionary! {
            "Type" => "Catalog",
            "Pages" => pages_id,
        });
        doc.trailer.set("Root", catalog_id);
        doc.save(path).unwrap();
    }

    #[test]
    fn extracts_and_renders_minimal_pdf() {
        let dir = tempfile::tempdir().unwrap();
        let pdf_path = dir.path().join("mini.pdf");
        let assets_dir = dir.path().join("assets");
        let cache_dir = dir.path().join("cache");
        std::fs::create_dir_all(&assets_dir).unwrap();
        create_minimal_pdf(&pdf_path);

        let book = crate::parsers::pdf::parse_pdf_file(&pdf_path, &assets_dir, "Mini").unwrap();
        assert!(!book.chapters.is_empty());
        assert!(book.chapters[0].plain_text.contains("Primer parrafo de prueba."));
        assert!(book.chapters[0].content_html.contains(r#"data-pdf-page="1""#));

        let svg_path = render_pdf_page_cached(&pdf_path, &cache_dir, 1, 800).unwrap();
        let svg = std::fs::read_to_string(&svg_path).unwrap();
        assert!(svg.contains("<svg"));
        assert!(svg.contains("Titulo PDF"));
    }

    #[test]
    fn decodes_identity_h_tounicode_cmap_without_shift_or_boxes() {
        let cmap = br#"
        /CIDInit /ProcSet findresource begin
        1 begincodespacerange
        <0000> <FFFF>
        endcodespacerange
        3 beginbfchar
        <0003> <0020>
        <0029> <0046>
        <0055> <00F3>
        endbfchar
        1 beginbfrange
        <0044> <005D> <0061>
        endbfrange
        endcmap
        "#;
        let dir = tempfile::tempdir().unwrap();
        let pdf_path = dir.path().join("cid.pdf");
        let assets_dir = dir.path().join("assets");
        std::fs::create_dir_all(&assets_dir).unwrap();

        let mut doc = Document::with_version("1.5");
        let pages_id = doc.new_object_id();
        let tu_id = doc.add_object(Stream::new(dictionary! {}, cmap.to_vec()));
        let font_id = doc.add_object(dictionary! {
            "Type" => "Font",
            "Subtype" => "Type0",
            "BaseFont" => "ABCDEF+Roboto-Regular",
            "Encoding" => "Identity-H",
            "ToUnicode" => tu_id,
        });
        let resources_id = doc.add_object(dictionary! {
            "Font" => dictionary! { "F1" => font_id },
        });
        // Encodes "F l u t t e r   ó" using shifted 2-byte GIDs:
        // 0029='F', 004F='l', 0058='u', 0057='t', 0057='t', 0048='e', 0055='ó' -> test exact CMap
        // Note: 'a'=0x44 -> 'l'=0x44+11=0x4F, 'u'=0x44+20=0x58, 't'=0x44+19=0x57, 'e'=0x44+4=0x48, 'r'=0x44+17=0x55
        // Let's use <0029><004F><0058><0057><0057><0048><0003><0044> => "Flutte a"
        let encoded: Vec<u8> = vec![
            0x00, 0x29, // F
            0x00, 0x4F, // l
            0x00, 0x58, // u
            0x00, 0x57, // t
            0x00, 0x57, // t
            0x00, 0x48, // e
            0x00, 0x03, // space
            0x00, 0x44, // a
        ];
        let content = Content {
            operations: vec![
                Operation::new("BT", vec![]),
                Operation::new("Tf", vec!["F1".into(), 12.into()]),
                Operation::new("Td", vec![72.into(), 700.into()]),
                Operation::new("Tj", vec![Object::String(encoded, StringFormat::Hexadecimal)]),
                Operation::new("ET", vec![]),
            ],
        };
        let content_id = doc.add_object(Stream::new(dictionary! {}, content.encode().unwrap()));
        let page_id = doc.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => pages_id,
            "Contents" => content_id,
            "Resources" => resources_id,
            "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
        });
        doc.objects.insert(
            pages_id,
            Object::Dictionary(dictionary! {
                "Type" => "Pages",
                "Kids" => vec![page_id.into()],
                "Count" => 1,
            }),
        );
        let catalog_id = doc.add_object(dictionary! {
            "Type" => "Catalog",
            "Pages" => pages_id,
        });
        doc.trailer.set("Root", catalog_id);
        doc.save(&pdf_path).unwrap();

        let book = crate::parsers::pdf::parse_pdf_file(&pdf_path, &assets_dir, "CID").unwrap();
        assert!(
            book.chapters[0].plain_text.contains("Flutte a"),
            "got: {}",
            book.chapters[0].plain_text
        );
    }

    #[test]
    fn extracts_image_only_on_page_that_draws_it_with_do_operator() {
        let dir = tempfile::tempdir().unwrap();
        let pdf_path = dir.path().join("shared_res.pdf");
        let assets_dir = dir.path().join("assets");
        std::fs::create_dir_all(&assets_dir).unwrap();

        let mut doc = Document::with_version("1.5");
        let pages_id = doc.new_object_id();
        let font_id = doc.add_object(dictionary! {
            "Type" => "Font",
            "Subtype" => "Type1",
            "BaseFont" => "Helvetica",
        });
        let img_id = doc.add_object(Stream::new(
            dictionary! {
                "Type" => "XObject",
                "Subtype" => "Image",
                "Filter" => "DCTDecode",
                "Width" => 100,
                "Height" => 80,
            },
            vec![0xFF, 0xD8, 0xFF, 0xD9],
        ));
        // Shared /Resources across all 3 pages (classic PDF pattern)
        let shared_res_id = doc.add_object(dictionary! {
            "Font" => dictionary! { "F1" => font_id },
            "XObject" => dictionary! { "Im1" => img_id },
        });

        let p1_content = Content {
            operations: vec![
                Operation::new("BT", vec![]),
                Operation::new("Tf", vec!["F1".into(), 11.into()]),
                Operation::new("Td", vec![60.into(), 600.into()]),
                Operation::new("Tj", vec![Object::string_literal("Solo texto pagina uno con contenido suficiente.")]),
                Operation::new("ET", vec![]),
            ],
        };
        let p2_content = Content {
            operations: vec![
                Operation::new("BT", vec![]),
                Operation::new("Tf", vec!["F1".into(), 11.into()]),
                Operation::new("Td", vec![60.into(), 700.into()]),
                Operation::new("Tj", vec![Object::string_literal("Texto arriba de la imagen.")]),
                Operation::new("ET", vec![]),
                Operation::new("q", vec![]),
                Operation::new("cm", vec![200.into(), 0.into(), 0.into(), 150.into(), 60.into(), 400.into()]),
                Operation::new("Do", vec!["Im1".into()]),
                Operation::new("Q", vec![]),
                Operation::new("BT", vec![]),
                Operation::new("Tf", vec!["F1".into(), 11.into()]),
                Operation::new("Td", vec![60.into(), 200.into()]),
                Operation::new("Tj", vec![Object::string_literal("Texto debajo de la imagen.")]),
                Operation::new("ET", vec![]),
            ],
        };
        let p3_content = Content {
            operations: vec![
                Operation::new("BT", vec![]),
                Operation::new("Tf", vec!["F1".into(), 11.into()]),
                Operation::new("Td", vec![60.into(), 600.into()]),
                Operation::new("Tj", vec![Object::string_literal("Solo texto pagina tres sin ninguna imagen.")]),
                Operation::new("ET", vec![]),
            ],
        };

        let c1 = doc.add_object(Stream::new(dictionary! {}, p1_content.encode().unwrap()));
        let c2 = doc.add_object(Stream::new(dictionary! {}, p2_content.encode().unwrap()));
        let c3 = doc.add_object(Stream::new(dictionary! {}, p3_content.encode().unwrap()));

        let mut kids = Vec::new();
        for cid in [c1, c2, c3] {
            let pid = doc.add_object(dictionary! {
                "Type" => "Page",
                "Parent" => pages_id,
                "Contents" => cid,
                "Resources" => shared_res_id,
                "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
            });
            kids.push(pid.into());
        }
        doc.objects.insert(
            pages_id,
            Object::Dictionary(dictionary! {
                "Type" => "Pages",
                "Kids" => kids,
                "Count" => 3,
            }),
        );
        let catalog_id = doc.add_object(dictionary! {
            "Type" => "Catalog",
            "Pages" => pages_id,
        });
        doc.trailer.set("Root", catalog_id);
        doc.save(&pdf_path).unwrap();

        let book = crate::parsers::pdf::parse_pdf_file(&pdf_path, &assets_dir, "Shared").unwrap();
        let html = &book.chapters[0].content_html;
        assert_eq!(html.matches("<img").count(), 1, "Image must only appear once, got: {html}");
        let above = html.find("Texto arriba").unwrap();
        let img_pos = html.find("<img").unwrap();
        let below = html.find("Texto debajo").unwrap();
        assert!(above < img_pos && img_pos < below, "Image misplaced: {html}");
    }
}
