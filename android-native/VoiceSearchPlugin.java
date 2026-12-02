package com.elmadawy.market.customer;

import android.app.Activity;
import android.content.Intent;
import android.speech.RecognizerIntent;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;

/**
 * Search by voice: opens the phone's own speech screen (Google), Egyptian Arabic first. The app needs no
 * microphone permission (the speech app records, not us), so no device is excluded for lacking a microphone,
 * and phones without a speech app simply do not show the button.
 */
@CapacitorPlugin(name = "VoiceSearch")
public class VoiceSearchPlugin extends Plugin {
    private Intent speechIntent() {
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "ar-EG");
        intent.putExtra(RecognizerIntent.EXTRA_PROMPT, "قول اسم المنتج");
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
        return intent;
    }

    @PluginMethod
    public void available(PluginCall call) {
        JSObject result = new JSObject();
        result.put("available", speechIntent().resolveActivity(getContext().getPackageManager()) != null);
        call.resolve(result);
    }

    @PluginMethod
    public void listen(PluginCall call) {
        Intent intent = speechIntent();
        if (intent.resolveActivity(getContext().getPackageManager()) == null) {
            call.reject("VOICE_UNAVAILABLE");
            return;
        }
        startActivityForResult(call, intent, "onSpeech");
    }

    @ActivityCallback
    private void onSpeech(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject out = new JSObject();
        Intent data = result.getData();
        ArrayList<String> texts = result.getResultCode() == Activity.RESULT_OK && data != null
            ? data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS) : null;
        if (texts == null || texts.isEmpty()) {
            out.put("text", null);
        } else {
            out.put("text", texts.get(0));
            out.put("alternatives", new JSArray(texts));
        }
        call.resolve(out);
    }
}
