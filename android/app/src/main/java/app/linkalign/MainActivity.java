package app.linkalign;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(RadioNetPlugin.class); // radio discovery + HTTPS to radios
        registerPlugin(SpeechPlugin.class);   // voice alignment guide
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
