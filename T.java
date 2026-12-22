import okhttp3.*; import java.util.*; import java.util.concurrent.*;
public class T {
  static String sh(String c) throws Exception { Process p=new ProcessBuilder("bash","-c",c).redirectErrorStream(true).start(); String s=new String(p.getInputStream().readAllBytes()); p.waitFor(); return s.trim(); }
  // comme l'appli : aucun délai dans OkHttp (React Native met 0), c'est le JavaScript qui annule (ici au bout de 5 s)
  static boolean go(OkHttpClient c, String u) throws Exception {
    long t=System.nanoTime(); Call k=c.newCall(new Request.Builder().url(u).build()); CompletableFuture<String> f=new CompletableFuture<>();
    k.enqueue(new Callback(){ public void onFailure(Call a, java.io.IOException e){f.complete("ECHEC "+e);} public void onResponse(Call a, Response r) throws java.io.IOException { String p=r.protocol()+" "+r.code(); r.body().bytes(); r.close(); f.complete(p);} });
    String r; try { r=f.get(5,TimeUnit.SECONDS);} catch(TimeoutException e){ k.cancel(); r="RIEN en 5 s (annulee)"; }
    System.out.printf("   %-40s %d ms%n", r, (System.nanoTime()-t)/1000000); return !r.startsWith("RIEN")&&!r.startsWith("ECHEC");
  }
  static void essai(String nom, OkHttpClient c, String u) throws Exception {
    System.out.println("== "+nom); go(c,u); go(c,u);
    String ports=sh("ss -tnp state established '( dport = :443 )' | grep 'pid="+ProcessHandle.current().pid()+",' | awk '{print $3}' | sed 's/.*://' | sort -u | tr '\\n' ' '");
    System.out.println("   -- connexion coupee sans prevenir (port "+ports+")");
    for (String p: ports.split(" ")) if(!p.isBlank()) sh("sudo iptables -A OUTPUT -p tcp --sport "+p+" -j DROP; sudo iptables -A INPUT -p tcp --dport "+p+" -j DROP");
    int ok=0; for(int i=0;i<8;i++){ if(go(c,u)) ok++; Thread.sleep(1000);} System.out.println("   => "+ok+" demandes sur 8 ont abouti"); c.connectionPool().evictAll(); c.dispatcher().executorService().shutdownNow();
  }
  static OkHttpClient.Builder rn(){ return new OkHttpClient.Builder().connectTimeout(0,TimeUnit.MILLISECONDS).readTimeout(0,TimeUnit.MILLISECONDS).writeTimeout(0,TimeUnit.MILLISECONDS); }
  public static void main(String[] a) throws Exception {
    String u="https://optigoing.fr/api/ping"; System.out.println("OkHttp "+OkHttp.VERSION);
    essai("comme l'appli aujourd'hui (HTTP/2)", rn().build(), u);
    essai("HTTP/1.1 seulement", rn().protocols(List.of(Protocol.HTTP_1_1)).build(), u);
    essai("HTTP/2 avec un battement toutes les 5 s", rn().pingInterval(5,TimeUnit.SECONDS).build(), u);
    System.exit(0);
  }
}
