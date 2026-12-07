package app.linkalign;

import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;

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

    @PluginMethod
    public void speak(PluginCall call) {
        final String text = call.getString("text", "");
        final float rate = call.getFloat("rate", 1.0f);
        whenReady(() -> {
            if (!ready) { call.reject("no text-to-speech engine is installed"); return; }
            for (PluginCall c : pending.values()) c.resolve(); // flushed by QUEUE_FLUSH below
            pending.clear();
            String id = "u" + seq.incrementAndGet();
            pending.put(id, call);
            tts.setSpeechRate(rate);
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
