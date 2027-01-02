package expo.modules.googlesignin

import android.util.Log
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class GoogleSignInModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("GoogleSignIn")

    // Google's own dialog. Returns the ID token and nothing else of the answer. null: the person closed it.
    AsyncFunction("signIn") Coroutine { clientId: String, nonce: String ->
      withContext(Dispatchers.Main) {
        val activity = appContext.throwingActivity
        val manager = CredentialManager.create(activity)
        val option = GetSignInWithGoogleOption.Builder(clientId).setNonce(nonce).build()
        val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
        try {
          GoogleIdTokenCredential.createFrom(manager.getCredential(activity, request).credential.data).idToken
        } catch (error: GetCredentialException) {
          // A wrong package name or SHA-1 at Google looks like a cancel. Only this text tells them apart.
          Log.w("GoogleSignIn", "${error.message}")
          if (error is GetCredentialCancellationException) null else throw error
        } finally {
          // Phones are shared: the next person is asked for the account again.
          runCatching { manager.clearCredentialState(ClearCredentialStateRequest()) }
        }
      }
    }
  }
}
