use tomo_core::error::{AppError, AppResult};

#[cfg(target_os = "android")]
mod imp {
    use super::*;
    use jni::objects::{JClass, JObject, JString, JValue};
    use jni::JavaVM;

    fn with_context<T, F>(f: F) -> AppResult<T>
    where
        F: FnOnce(&mut jni::JNIEnv, JObject) -> Result<T, String>,
    {
        let ctx = ndk_context::android_context();
        let vm = unsafe { JavaVM::from_raw(ctx.vm().cast()) }
            .map_err(|e| AppError::Parse(format!("No se pudo acceder a la VM de Android: {e}")))?;
        let mut env = vm.attach_current_thread().map_err(|e| {
            AppError::Parse(format!("No se pudo adjuntar el hilo de Android: {e}"))
        })?;
        let context = unsafe { JObject::from_raw(ctx.context().cast()) };
        f(&mut env, context).map_err(AppError::Parse)
    }

    fn load_installer_class<'a>(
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
            .new_string("com.tomo.reader.AppUpdateInstaller")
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

    fn take_jni_error(env: &mut jni::JNIEnv, fallback: String) -> String {
        if env.exception_check().unwrap_or(false) {
            if let Ok(throwable) = env.exception_occurred() {
                let _ = env.exception_clear();
                if let Ok(message) = env
                    .call_method(&throwable, "getMessage", "()Ljava/lang/String;", &[])
                    .and_then(|v| v.l())
                {
                    if !message.is_null() {
                        let jstr = JString::from(message);
                        let value = env
                            .get_string(&jstr)
                            .ok()
                            .map(String::from)
                            .unwrap_or_default();
                        if !value.is_empty() {
                            return value;
                        }
                    }
                }
            } else {
                let _ = env.exception_clear();
            }
        }
        fallback
    }

    pub fn can_install() -> AppResult<bool> {
        with_context(|env, context| {
            let class = load_installer_class(env, &context)?;
            env.call_static_method(
                class,
                "canInstall",
                "(Landroid/content/Context;)Z",
                &[JValue::Object(&context)],
            )
            .and_then(|v| v.z())
            .map_err(|e| take_jni_error(env, e.to_string()))
        })
    }

    pub fn request_install_permission() -> AppResult<()> {
        with_context(|env, context| {
            let class = load_installer_class(env, &context)?;
            env.call_static_method(
                class,
                "openInstallPermissionSettings",
                "(Landroid/content/Context;)V",
                &[JValue::Object(&context)],
            )
            .map(|_| ())
            .map_err(|e| take_jni_error(env, e.to_string()))
        })
    }

    pub fn verify_apk(path: &str) -> AppResult<()> {
        with_context(|env, context| {
            let class = load_installer_class(env, &context)?;
            let jpath = env.new_string(path).map_err(|e| e.to_string())?;
            let path_obj = JObject::from(jpath);
            let result = env
                .call_static_method(
                    class,
                    "verifyApk",
                    "(Landroid/content/Context;Ljava/lang/String;)Ljava/lang/String;",
                    &[JValue::Object(&context), JValue::Object(&path_obj)],
                )
                .and_then(|v| v.l())
                .map_err(|e| take_jni_error(env, e.to_string()))?;
            let jresult = JString::from(result);
            let message: String = env
                .get_string(&jresult)
                .map_err(|e| e.to_string())?
                .into();
            if message.is_empty() {
                Ok(())
            } else {
                Err(message)
            }
        })
    }

    pub fn install_apk(path: &str) -> AppResult<()> {
        verify_apk(path)?;
        with_context(|env, context| {
            let class = load_installer_class(env, &context)?;
            let jpath = env.new_string(path).map_err(|e| e.to_string())?;
            let path_obj = JObject::from(jpath);
            env.call_static_method(
                class,
                "install",
                "(Landroid/content/Context;Ljava/lang/String;)V",
                &[JValue::Object(&context), JValue::Object(&path_obj)],
            )
            .map(|_| ())
            .map_err(|e| take_jni_error(env, e.to_string()))
        })
    }
}

#[cfg(not(target_os = "android"))]
mod imp {
    use super::*;

    pub fn can_install() -> AppResult<bool> {
        Ok(false)
    }

    pub fn request_install_permission() -> AppResult<()> {
        Err(AppError::InvalidInput(
            "La instalación de actualizaciones solo está disponible en Android".into(),
        ))
    }

    pub fn verify_apk(_path: &str) -> AppResult<()> {
        Err(AppError::InvalidInput(
            "La instalación de actualizaciones solo está disponible en Android".into(),
        ))
    }

    pub fn install_apk(_path: &str) -> AppResult<()> {
        Err(AppError::InvalidInput(
            "La instalación de actualizaciones solo está disponible en Android".into(),
        ))
    }
}

pub fn can_install() -> AppResult<bool> {
    imp::can_install()
}

pub fn request_install_permission() -> AppResult<()> {
    imp::request_install_permission()
}

pub fn verify_apk(path: &str) -> AppResult<()> {
    imp::verify_apk(path)
}

pub fn install_apk(path: &str) -> AppResult<()> {
    imp::install_apk(path)
}
