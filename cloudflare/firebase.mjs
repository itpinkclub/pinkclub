const enc = new TextEncoder();
const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const json64 = value => b64(enc.encode(JSON.stringify(value)));
export function testProject(env){
 const id=env.TEST_FIREBASE_PROJECT_ID;
 if(typeof id!=="string" || !id.trim())throw Error("configuration_project_missing");
 if(!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(id))throw Error("configuration_project_format");
 if(id==="itpinkclub-a786e")throw Error("configuration_original_project_blocked");
 return id;
}
export async function firebaseToken(env) {
 const id=testProject(env);
 if(typeof env.TEST_FIREBASE_SERVICE_ACCOUNT_JSON!=="string" || !env.TEST_FIREBASE_SERVICE_ACCOUNT_JSON.trim())throw Error("configuration_secret_missing");
 const sa=JSON.parse(env.TEST_FIREBASE_SERVICE_ACCOUNT_JSON);
 if(!sa || typeof sa!=="object" || !sa.project_id)throw Error("configuration_json_missing_project");
 if(sa.project_id!==id)throw Error("configuration_project_mismatch");
 if(typeof sa.client_email!=="string" || typeof sa.private_key!=="string" || !sa.client_email || !sa.private_key)throw Error("configuration_json_missing_credentials");
 const pem=sa.private_key.replace(/\\n/g,"\n").replace(/-----[^-]+-----|\s/g,"");
 const key=await crypto.subtle.importKey("pkcs8",Uint8Array.from(atob(pem),c=>c.charCodeAt(0)),{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["sign"]);
 const now=Math.floor(Date.now()/1000);
 const assertion=json64({alg:"RS256",typ:"JWT"})+"."+json64({iss:sa.client_email,scope:"https://www.googleapis.com/auth/datastore",aud:"https://oauth2.googleapis.com/token",iat:now,exp:now+3600});
 const signature=await crypto.subtle.sign("RSASSA-PKCS1-v1_5",key,enc.encode(assertion));
 const res=await fetch("https://oauth2.googleapis.com/token",{method:"POST",body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion:assertion+"."+b64(signature)})});
 const data=await res.json();
 if(!res.ok||!data.access_token) throw Error("oauth_"+res.status);
 return data.access_token;
}
export async function checkFirebase(env){
 const token=await firebaseToken(env);
 const res=await fetch("https://firestore.googleapis.com/v1/projects/"+testProject(env)+"/databases/(default)/documents/itpinkclub_infinitepay_orders_test?pageSize=1",{headers:{Authorization:"Bearer "+token}});
 if(!res.ok) throw Error("firestore_"+res.status);
 return true;
}
