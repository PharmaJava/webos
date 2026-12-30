// A pretend Cloudflare WARP for test-warp.js: the registration (HTTP) and a real WireGuard peer with this computer's own
// network behind it. Run inside its own network (unshare -n).   testpeer <http port> <wireguard port> <port told to clients>
package main

import (
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/exec"

	"golang.org/x/crypto/curve25519"
	"golang.zx2c4.com/wireguard/conn"
	"golang.zx2c4.com/wireguard/device"
	"golang.zx2c4.com/wireguard/tun"
)

type bind struct{ conn.Bind }

var bad int

func (b bind) Send(p [][]byte, ep conn.Endpoint) error { // (Cloudflare's reserved bytes, both ways)
	for _, x := range p {
		copy(x[1:4], []byte{7, 8, 9})
	}
	return b.Bind.Send(p, ep)
}
func (b bind) Open(port uint16) ([]conn.ReceiveFunc, uint16, error) {
	f, p, err := b.Bind.Open(port)
	for i := range f {
		g := f[i]
		f[i] = func(pk [][]byte, sz []int, ep []conn.Endpoint) (int, error) {
			n, err := g(pk, sz, ep)
			for k := 0; k < n; k++ {
				if sz[k] > 3 {
					if pk[k][1] != 7 || pk[k][2] != 8 || pk[k][3] != 9 {
						bad++
						pk[k][0] = 99
					}
					pk[k][1], pk[k][2], pk[k][3] = 0, 0, 0
				}
			}
			return n, err
		}
	}
	return f, p, err
}
func main() {
	t, err := tun.CreateTUN("wt0", 1280)
	if err != nil {
		log.Fatal(err)
	}
	for _, a := range []string{"addr add 172.16.0.1/24 dev wt0", "addr add 1.1.1.1/32 dev wt0", "addr add 93.184.0.1/32 dev wt0", "link set wt0 up"} {
		if o, err := exec.Command("sh", "-c", "ip "+a).CombinedOutput(); err != nil {
			log.Fatal(a, string(o))
		}
	}
	var priv [32]byte
	rand.Read(priv[:])
	pub, _ := curve25519.X25519(priv[:], curve25519.Basepoint)
	d := device.NewDevice(t, bind{conn.NewStdNetBind()}, device.NewLogger(device.LogLevelError, "[peer] "))
	if err := d.IpcSet(fmt.Sprintf("private_key=%s\nlisten_port=%s\n", hex.EncodeToString(priv[:]), os.Args[2])); err != nil {
		log.Fatal(err)
	}
	d.Up()
	http.HandleFunc("/bad", func(w http.ResponseWriter, r *http.Request) { fmt.Fprint(w, bad) })
	http.HandleFunc("/reg", func(w http.ResponseWriter, r *http.Request) {
		var q struct{ Key string }
		json.NewDecoder(r.Body).Decode(&q)
		k, _ := base64.StdEncoding.DecodeString(q.Key)
		if err := d.IpcSet("public_key=" + hex.EncodeToString(k) + "\nallowed_ip=172.16.0.2/32\n"); err != nil {
			http.Error(w, err.Error(), 500)
			return
		}
		fmt.Fprintf(w, `{"id":"x","token":"t","config":{"client_id":"%s","peers":[{"public_key":"%s","endpoint":{"host":"127.0.0.1:%s"}}],"interface":{"addresses":{"v4":"172.16.0.2","v6":""}}}}`,
			base64.StdEncoding.EncodeToString([]byte{7, 8, 9}), base64.StdEncoding.EncodeToString(pub), os.Args[3])
	})
	fmt.Println("up")
	log.Fatal(http.ListenAndServe("127.0.0.1:"+os.Args[1], nil))
}
