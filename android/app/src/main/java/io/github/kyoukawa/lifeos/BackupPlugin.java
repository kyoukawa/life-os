package io.github.kyoukawa.lifeos;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/** Uses Android's document picker; no broad storage permission, no network. */
@CapacitorPlugin(name = "Backup")
public class BackupPlugin extends Plugin {
    private static final int MAX_BYTES = 20_000_000;

    @PluginMethod
    public void save(PluginCall call) {
        String text = call.getString("text");
        String filename = call.getString("filename", "life-os-backup.json");
        if (text == null) { call.reject("Missing backup text"); return; }
        File staged = null;
        try {
            byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
            if (bytes.length > MAX_BYTES) { call.reject("Backup exceeds 20 MB"); return; }
            staged = File.createTempFile("life-os-export-", ".json", getContext().getCacheDir());
            try (OutputStream out = new FileOutputStream(staged)) { out.write(bytes); }
            // Capacitor persists PluginCall options in activity state. Never put the
            // full JSON in that Bundle: Android Binder has a small transaction limit.
            call.getData().remove("text");
            call.getData().put("stagedFile", staged.getName());
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("application/json");
            intent.putExtra(Intent.EXTRA_TITLE, filename);
            startActivityForResult(call, intent, "saved");
        } catch (Exception e) {
            if (staged != null) staged.delete();
            call.reject("Cannot prepare backup", e);
        }
    }

    @ActivityCallback
    private void saved(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri uri = result.getData() == null ? null : result.getData().getData();
        String name = call.getString("stagedFile", "");
        if (!name.matches("life-os-export-[a-zA-Z0-9-]+\\.json")) {
            call.reject("Missing staged backup; please export again"); return;
        }
        File staged = new File(getContext().getCacheDir(), name);
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            staged.delete();
            call.resolve(new JSObject().put("cancelled", true)); return;
        }
        getBridge().execute(() -> {
            try (InputStream in = new FileInputStream(staged);
                 OutputStream out = getContext().getContentResolver().openOutputStream(uri, "wt")) {
                if (out == null) throw new Exception("Cannot open destination");
                byte[] buffer = new byte[8192];
                int count;
                while ((count = in.read(buffer)) != -1) out.write(buffer, 0, count);
                out.flush();
                call.resolve(new JSObject().put("cancelled", false));
            } catch (Exception e) { call.reject("Backup export failed", e); }
            finally { staged.delete(); }
        });
    }

    @PluginMethod
    public void open(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        // Some document providers do not classify JSON correctly.
        intent.setType("*/*");
        startActivityForResult(call, intent, "opened");
    }

    @ActivityCallback
    private void opened(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri uri = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            call.resolve(new JSObject().put("cancelled", true)); return;
        }
        getBridge().execute(() -> {
            try (InputStream in = getContext().getContentResolver().openInputStream(uri);
                 ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                if (in == null) throw new Exception("Cannot open document");
                byte[] buffer = new byte[8192];
                int count;
                while ((count = in.read(buffer)) != -1) {
                    if (out.size() + count > MAX_BYTES) throw new Exception("Backup exceeds 20 MB");
                    out.write(buffer, 0, count);
                }
                call.resolve(new JSObject().put("cancelled", false)
                    .put("text", out.toString(StandardCharsets.UTF_8.name())));
            } catch (Exception e) { call.reject("Backup import failed (maximum 20 MB)", e); }
        });
    }
}
