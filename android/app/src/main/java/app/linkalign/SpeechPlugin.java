package app.linkalign;

import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/** Native text-to-speech for the voice alignment guide (Android WebView lacks speechSynthesis). See src/speech.js. */
@CapacitorPlugin(name = "Speech")
public class SpeechPlugin extends Plugin {
    private TextToSpeech tts;
    private Boolean ready = null;                       // null = initialising
    private final List<Runnable> waiting = new ArrayList<>();
    private final Map<String, PluginCall> pending = new ConcurrentHashMap<>();
    private final AtomicInteger seq = new AtomicInteger();
    private String voiceName = "";                      // voice last chosen in the app ("" = engine default)

    private synchronized void whenReady(Runnable r) {
        if (ready != null) { r.run(); return; }
        waiting.add(r);
        if (tts != null) return;
        tts = new TextToSpeech(getContext(), status -> {
            synchronized (SpeechPlugin.this) {
                ready = status == TextToSpeech.SUCCESS;
                if (ready) {
                    int res = tts.setLanguage(Locale.getDefault());
                    if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) tts.setLanguage(Locale.US);
                    tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                        @Override public void onStart(String id) { }
                        @Override public void onDone(String id) { finish(id); }
                        @SuppressWarnings("deprecation") @Override public void onError(String id) { finish(id); } // still abstract
                        @Override public void onError(String id, int code) { finish(id); }
                        @Override public void onStop(String id, boolean interrupted) { finish(id); }
                    });
                }
                for (Runnable w : waiting) w.run();
                waiting.clear();
            }
        });
    }

    private void finish(String id) { PluginCall c = pending.remove(id); if (c != null) c.resolve(); }

    @PluginMethod
    public void init(PluginCall call) {
        whenReady(() -> { if (ready) call.resolve(); else call.reject("no text-to-speech engine is installed"); });
    }

    /** Installed voices: id (Voice name), lang (BCP 47), quality, network (needs internet), installed. */
    @PluginMethod
    public void getVoices(PluginCall call) {
        whenReady(() -> {
            if (!ready) { call.reject("no text-to-speech engine is installed"); return; }
            JSArray list = new JSArray();
            try {
                for (Voice v : tts.getVoices()) {
                    JSObject o = new JSObject();
                    o.put("id", v.getName());
                    o.put("lang", v.getLocale().toLanguageTag());
                    o.put("quality", v.getQuality());
                    o.put("network", v.isNetworkConnectionRequired());
                    o.put("installed", v.getFeatures() == null || !v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED));
                    list.put(o);
                }
            } catch (Exception e) { /* some engines throw before their voice data is ready: return what we have */ }
            JSObject res = new JSObject();
            res.put("voices", list);
            Voice cur = null; try { cur = tts.getVoice(); } catch (Exception ignored) { }
            res.put("current", cur != null ? cur.getName() : "");
            call.resolve(res);
        });
    }

    private void applyVoice(String name) {
        if (name == null) name = "";
        if (name.equals(voiceName)) return;
        voiceName = name;
        if (name.isEmpty()) {
            int res = tts.setLanguage(Locale.getDefault());
            if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) tts.setLanguage(Locale.US);
            return;
        }
        try {
            for (Voice v : tts.getVoices()) if (v.getName().equals(name)) { tts.setVoice(v); return; }
        } catch (Exception ignored) { }
    }

    @PluginMethod
    public void speak(PluginCall call) {
        final String text = call.getString("text", "");
        final float rate = call.getFloat("rate", 1.0f);
        final float pitch = call.getFloat("pitch", 1.0f);
        final String voice = call.getString("voice", "");
        whenReady(() -> {
            if (!ready) { call.reject("no text-to-speech engine is installed"); return; }
            for (PluginCall c : pending.values()) c.resolve(); // flushed by QUEUE_FLUSH below
            pending.clear();
            String id = "u" + seq.incrementAndGet();
            pending.put(id, call);
            applyVoice(voice);
            tts.setSpeechRate(rate);
            tts.setPitch(pitch);
            if (tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, id) != TextToSpeech.SUCCESS) finish(id);
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        if (tts != null && Boolean.TRUE.equals(ready)) tts.stop();
        for (PluginCall c : pending.values()) c.resolve();
        pending.clear();
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        if (tts != null) { tts.stop(); tts.shutdown(); }
    }
}
