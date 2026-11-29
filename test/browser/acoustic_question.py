"""Decode a synthetic English question offline for the browser recognition-contract test.

The constrained test recognizer runs in CI. It does not represent a successful
connection to a browser vendor's speech recognition service.
"""
from pathlib import Path
import subprocess
import tempfile


def decode_question():
    from pocketsphinx import Decoder
    with tempfile.TemporaryDirectory() as temp:
        folder=Path(temp)
        wav=folder/'utterance.wav'
        subprocess.run(['espeak-ng','-v','en-us','-s','135','-w',str(wav),
            'Seat three, why did you reject my team?'],check=True)
        samples=subprocess.check_output(['ffmpeg','-v','error','-i',str(wav),'-ac','1','-ar','16000',
            '-f','s16le','pipe:1'])
        gram=folder/'table.gram'
        gram.write_text('#JSGF V1.0;\ngrammar table;\npublic <question> = seat (two | three | four | five) why did you (reject | approve) my team;\n')
        decoder=Decoder(lm=None,jsgf=str(gram),samprate=16000,loglevel='ERROR')
        decoder.start_utt()
        decoder.process_raw(bytes(9600)+samples+bytes(9600),False,True)
        decoder.end_utt()
        result=decoder.hyp()
        assert result and result.hypstr=='seat three why did you reject my team', 'Controlled acoustic decoding did not recover the addressed seat and question'
        return result.hypstr


# Deliver only the transcript obtained from the decoder. The user-facing app
# still requires its normal consent and review actions before posting anything.
ADAPTER="""() => {
  window.qaRecognitionStarts=0;
  class AcousticContract {
    start(){qaRecognitionStarts++;window.qaRecognition=this;}
    stop(){
      this.onresult?.({resultIndex:0,results:[Object.assign([{transcript:window.qaDecoded}],{isFinal:true})]});
      this.onend?.();
    }
    abort(){this.onend?.();}
  }
  Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:AcousticContract});
}"""
