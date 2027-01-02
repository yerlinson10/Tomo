/// Resolves Android `content://` display names and MIME types.
/// Storage Access Framework URIs often have no file extension.

#[cfg(target_os = "android")]
mod imp {
    use jni::objects::{JClass, JObject, JString, JValue};
    use jni::JavaVM;

    fn with_context<T, F>(f: F) -> Option<T>
    where
        F: FnOnce(&mut jni::JNIEnv, JObject) -> Result<T, String>,
    {
        let ctx = ndk_context::android_context();
        let vm = unsafe { JavaVM::from_raw(ctx.vm().cast()) }.ok()?;
        let mut env = vm.attach_current_thread().ok()?;
        let context = unsafe { JObject::from_raw(ctx.context().cast()) };
        f(&mut env, context).ok()
    }

    fn load_class<'a>(
        env: &mut jni::JNIEnv<'a>,
        context: &JObject,
    ) -> Result<JClass<'a>, String> {
        let class = env
            .call_method(context, "getClass", "()Ljava/lang/Class;", &[])
            .and_then(|v| v.l())
            .map_err(|e| e.to_string())?;
        let loader = env
            .call_method(&class, "getClassLoader", "()Ljava/lang/ClassLoader;", &[])
            .and_then(|v| v.l())
            .map_err(|e| e.to_string())?;
        let name = env
            .new_string("com.tomo.reader.ContentUriInfo")
            .map_err(|e| e.to_string())?;
        let name_obj = JObject::from(name);
        let loaded = env
            .call_method(
                loader,
                "loadClass",
                "(Ljava/lang/String;)Ljava/lang/Class;",
                &[JValue::Object(&name_obj)],
            )
            .and_then(|v| v.l())
            .map_err(|e| e.to_string())?;
        Ok(JClass::from(loaded))
    }

    fn call_string_method(uri: &str, method: &str) -> Option<String> {
        with_context(|env, context| {
            let class = load_class(env, &context)?;
            let juri = env.new_string(uri).map_err(|e| e.to_string())?;
            let uri_obj = JObject::from(juri);
            let result = env
                .call_static_method(
                    class,
                    method,
                    "(Landroid/content/Context;Ljava/lang/String;)Ljava/lang/String;",
                    &[JValue::Object(&context), JValue::Object(&uri_obj)],
                )
                .and_then(|v| v.l())
                .map_err(|e| {
                    if env.exception_check().unwrap_or(false) {
                        let _ = env.exception_clear();
                    }
                    e.to_string()
                })?;
            if result.is_null() {
                return Ok(String::new());
            }
            let jstr = JString::from(result);
            let value: String = env.get_string(&jstr).map_err(|e| e.to_string())?.into();
            Ok(value)
        })
        .filter(|s| !s.trim().is_empty())
    }

    pub fn display_name(uri: &str) -> Option<String> {
        call_string_method(uri, "displayName")
    }

    pub fn mime_type(uri: &str) -> Option<String> {
        call_string_method(uri, "mimeType")
    }
}

#[cfg(not(target_os = "android"))]
mod imp {
    pub fn display_name(_uri: &str) -> Option<String> {
        None
    }

    pub fn mime_type(_uri: &str) -> Option<String> {
        None
    }
}

pub fn display_name(uri: &str) -> Option<String> {
    imp::display_name(uri)
}

pub fn mime_type(uri: &str) -> Option<String> {
    imp::mime_type(uri)
}
